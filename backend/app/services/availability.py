from __future__ import annotations

from datetime import date, time, timedelta
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app.database import utcnow
from app.domain.availability import (
    DEFAULT_OPENING,
    HALF_DAY_AFTERNOON,
    HALF_DAY_MORNING,
    HALF_DAYS,
    OpeningSchedule,
    TimeWindow,
    meal_is_allowed,
    validate_day_answer,
)
from app.domain.errors import DomainError
from app.domain.periods import (
    WEEKDAY_LABELS,
    admin_current_period_start,
    admin_period_options,
    current_period_start,
    ensure_visible_period,
    is_day_editable,
    period_days,
    period_end,
    validate_period_start,
    visible_period_starts,
)
from app.domain.sites import DEFAULT_SITE, SITES, ensure_known_site
from app.domain.suggestions import HistoryDay, suggest_day
from app.models import (
    AvailabilityResponse,
    DayAvailability,
    MealExclusion,
    SiteOpeningHours,
    Volunteer,
)
from app.schemas import (
    DayAnswerOut,
    DayPresencesOut,
    DayViewOut,
    HalfDayAnswerOut,
    OpeningHoursOut,
    PeriodOptionOut,
    PeriodSaveIn,
    PeriodViewOut,
    SiteWithHoursOut,
    VolunteerAccessOut,
    WeekDayOut,
    WeekPresenceOut,
    WeekViewOut,
    WeekVolunteerOut,
)


def load_opening_hours(session: Session, site: str) -> dict[int, SiteOpeningHours]:
    rows = session.scalars(
        select(SiteOpeningHours).where(SiteOpeningHours.site == site)
    ).all()
    return {hours.weekday: hours for hours in rows}


def opening_hours_out(hours: dict[int, SiteOpeningHours]) -> list[OpeningHoursOut]:
    return [
        OpeningHoursOut(
            weekday=weekday,
            open=hours[weekday].open_time,
            close=hours[weekday].close_time,
            morning_end=hours[weekday].morning_end_time,
            afternoon_start=hours[weekday].afternoon_start_time,
        )
        for weekday in sorted(hours)
    ]


def schedule_for(hours: dict[int, SiteOpeningHours], weekday: int) -> OpeningSchedule | None:
    value = hours.get(weekday)
    if value is None:
        return None
    return OpeningSchedule(
        TimeWindow(value.open_time, value.morning_end_time),
        TimeWindow(value.afternoon_start_time, value.close_time),
    )


def recorded_presence(
    row: DayAvailability | None, schedule: OpeningSchedule
) -> TimeWindow | None:
    if row is None:
        return None
    if row.start_time is not None and row.end_time is not None:
        return TimeWindow(row.start_time, row.end_time)
    window = schedule.for_half(row.half_day)
    return window if window.open_time < window.close_time else None


def sites_with_hours(session: Session) -> list[SiteWithHoursOut]:
    return [
        SiteWithHoursOut(
            code=site.code,
            name=site.name,
            opening_hours=opening_hours_out(load_opening_hours(session, site.code)),
        )
        for site in SITES
    ]


def load_visible_responses(
    session: Session, volunteer_id: UUID, starts: list[date]
) -> dict[date, AvailabilityResponse]:
    if not starts:
        return {}
    responses = session.scalars(
        select(AvailabilityResponse)
        .where(
            AvailabilityResponse.volunteer_id == volunteer_id,
            AvailabilityResponse.period_start.in_(starts),
        )
        .options(selectinload(AvailabilityResponse.days))
    ).all()
    return {response.period_start: response for response in responses}


def load_history(
    session: Session, volunteer_id: UUID, today: date
) -> dict[tuple[int, str], list[HistoryDay]]:
    """Quatre dernières périodes achevées renseignées, par jour de la semaine."""
    # Le samedi de la période doit être strictement antérieur à aujourd'hui.
    last_start = today - timedelta(days=4)
    responses = session.scalars(
        select(AvailabilityResponse)
        .where(
            AvailabilityResponse.volunteer_id == volunteer_id,
            AvailabilityResponse.period_start < last_start,
        )
        .order_by(AvailabilityResponse.period_start.desc())
        .limit(4)
        .options(selectinload(AvailabilityResponse.days))
    ).all()

    # Une entrée par demi-journée : les propositions sont calculées séparément pour
    # le matin et l'après-midi.
    history: dict[tuple[int, str], list[HistoryDay]] = {
        (weekday, half_day): [] for weekday in WEEKDAY_LABELS for half_day in HALF_DAYS
    }
    for response in responses:
        for day in response.days:
            key = (day.weekday, day.half_day)
            if key not in history:
                continue
            history[key].append(
                HistoryDay(
                    kind=day.kind,
                    start=day.start_time,
                    end=day.end_time,
                    period_start=response.period_start,
                    submitted_at=response.submitted_at,
                )
            )
    return history


def _suggestion_out(suggested) -> HalfDayAnswerOut | None:
    if suggested is None:
        return None
    return HalfDayAnswerOut(
        kind=suggested.kind, start=suggested.start, end=suggested.end
    )


def _half_day_answer_out(
    day: DayAvailability | None, default_site: str
) -> HalfDayAnswerOut | None:
    if day is None:
        return None
    site = day.site or default_site
    if site not in {info.code for info in SITES}:
        site = DEFAULT_SITE
    return HalfDayAnswerOut(
        kind=day.kind,
        start=day.start_time,
        end=day.end_time,
        site=site,  # type: ignore[arg-type]
    )


def _answered_dates(
    response: AvailabilityResponse | None, dates: list[date]
) -> set[date]:
    if response is None:
        return set()
    return set(dates if response.answered_dates is None else response.answered_dates)


def build_period_view(
    *,
    period_start: date,
    response: AvailabilityResponse | None,
    today: date,
    history: dict[tuple[int, str], list[HistoryDay]],
    default_site: str,
) -> PeriodViewOut:
    rows = (
        {(row.day_date, row.half_day): row for row in response.days} if response else {}
    )
    dates = period_days(period_start)
    answered_dates = _answered_dates(response, dates)
    days: list[DayViewOut] = []
    for day_date in dates:
        weekday = day_date.weekday()
        editable = is_day_editable(day_date, today)
        answered = day_date in answered_dates
        answer = None
        row_morning = rows.get((day_date, HALF_DAY_MORNING))
        row_afternoon = rows.get((day_date, HALF_DAY_AFTERNOON))
        if row_morning is not None or row_afternoon is not None:
            answer = DayAnswerOut(
                matin=_half_day_answer_out(row_morning, default_site),
                apres_midi=_half_day_answer_out(row_afternoon, default_site),
            )
        suggestion = None
        if editable and not answered:
            suggested_morning = suggest_day(history.get((weekday, HALF_DAY_MORNING), []))
            suggested_afternoon = suggest_day(
                history.get((weekday, HALF_DAY_AFTERNOON), [])
            )
            if suggested_morning is not None or suggested_afternoon is not None:
                suggestion = DayAnswerOut(
                    matin=_suggestion_out(suggested_morning),
                    apres_midi=_suggestion_out(suggested_afternoon),
                )
        days.append(
            DayViewOut(
                date=day_date,
                weekday=weekday,
                editable=editable,
                answered=answered,
                answer=answer,
                suggestion=suggestion,
            )
        )

    return PeriodViewOut(
        start=period_start,
        end=period_end(period_start),
        submitted=response is not None,
        submitted_at=response.submitted_at if response else None,
        days=days,
    )


def build_volunteer_access(
    session: Session, volunteer: Volunteer, today: date
) -> VolunteerAccessOut:
    starts = visible_period_starts(today)
    responses = load_visible_responses(session, volunteer.id, starts)
    history = load_history(session, volunteer.id, today)
    default_site = volunteer.default_site or DEFAULT_SITE
    sites = sites_with_hours(session)

    periods = [
        build_period_view(
            period_start=start,
            response=responses.get(start),
            today=today,
            history=history,
            default_site=default_site,
        )
        for start in starts
    ]
    return VolunteerAccessOut(
        volunteer_name=volunteer.name,
        first_name=volunteer.first_name,
        today=today,
        default_site=default_site,  # type: ignore[arg-type]
        sites=sites,
        periods=periods,
    )


def list_day_presences(
    session: Session, day_date: date, site: str, today: date
) -> DayPresencesOut:
    if day_date.weekday() not in WEEKDAY_LABELS or not is_day_editable(day_date, today):
        raise DomainError("Ce jour n'est pas ouvert à la saisie.", status_code=409)
    period_start = current_period_start(day_date)
    ensure_visible_period(period_start, today)

    rows = session.execute(
        select(DayAvailability.half_day, Volunteer.first_name)
        .join(AvailabilityResponse, DayAvailability.response_id == AvailabilityResponse.id)
        .join(Volunteer, AvailabilityResponse.volunteer_id == Volunteer.id)
        .where(
            AvailabilityResponse.period_start == period_start,
            DayAvailability.day_date == day_date,
            func.coalesce(DayAvailability.site, DEFAULT_SITE) == site,
            Volunteer.is_active.is_(True),
        )
        .order_by(Volunteer.first_name)
    )
    names: dict[str, list[str]] = {half_day: [] for half_day in HALF_DAYS}
    for half_day, first_name in rows:
        names[half_day].append(first_name)
    return DayPresencesOut(matin=names[HALF_DAY_MORNING], apres_midi=names[HALF_DAY_AFTERNOON])


def build_single_period_view(
    session: Session, volunteer: Volunteer, response: AvailabilityResponse, today: date
) -> PeriodViewOut:
    return build_period_view(
        period_start=response.period_start,
        response=response,
        today=today,
        history=load_history(session, volunteer.id, today),
        default_site=volunteer.default_site or DEFAULT_SITE,
    )


def save_period(
    session: Session,
    volunteer: Volunteer,
    period_start: date,
    payload: PeriodSaveIn,
    today: date,
) -> AvailabilityResponse:
    validate_period_start(period_start)
    ensure_visible_period(period_start, today)

    # Sérialise les sauvegardes d'un même bénévole : deux requêtes simultanées ne
    # peuvent plus créer deux fois la même réponse (contraintes d'unicité).
    session.execute(
        select(Volunteer.id).where(Volunteer.id == volunteer.id).with_for_update()
    )

    expected_days = period_days(period_start)
    seen: set[date] = set()
    for item in payload.days:
        if item.date in seen:
            raise DomainError("Un jour ne peut être renseigné qu'une seule fois.")
        seen.add(item.date)
        if item.date not in expected_days:
            raise DomainError("Le jour indiqué n'appartient pas à cette période.")
        if not is_day_editable(item.date, today):
            raise DomainError(
                "Ce jour n'est plus modifiable : les réponses ferment à 23 h 59 la veille.",
                status_code=409,
            )

    default_site = volunteer.default_site or DEFAULT_SITE
    site_hours = {
        site.code: load_opening_hours(session, site.code) for site in SITES
    }
    response = session.scalar(
        select(AvailabilityResponse).where(
            AvailabilityResponse.volunteer_id == volunteer.id,
            AvailabilityResponse.period_start == period_start,
        )
    )
    existing = (
        {(day.day_date, day.half_day): day for day in response.days} if response else {}
    )

    # Chaque demi-journée est validée séparément, puis normalisée (site retenu).
    normalized: dict[tuple[date, str], tuple[str, time | None, time | None, str | None]] = {}
    for item in payload.days:
        for half_day in HALF_DAYS:
            answer = getattr(item, half_day)
            if answer is None:
                continue
            site = None
            if answer.kind != "unavailable":
                site = ensure_known_site(answer.site or default_site)
            key = (item.date, half_day)
            previous = existing.get(key)
            if (
                answer.kind == "slot" and answer.start is not None and answer.end is not None
                and previous and (previous.site or DEFAULT_SITE) == site
                and (answer.start, answer.end) == (previous.start_time, previous.end_time)
            ):
                # L'autre demi-journée peut être modifiée en gardant la première telle quelle,
                # même si les horaires d'ouverture ont changé entre les deux saisies.
                normalized[key] = (previous.kind, answer.start, answer.end, site)
                continue
            schedule = schedule_for(site_hours[site], item.date.weekday()) if site else None
            window = schedule.for_half(half_day) if schedule else None
            validate_day_answer(
                kind=answer.kind,
                start=answer.start,
                end=answer.end,
                window=window,
            )
            normalized[key] = (
                answer.kind,
                window.open_time if answer.kind == "all_day" and window else answer.start,
                window.close_time if answer.kind == "all_day" and window else answer.end,
                site,
            )

    if response is None:
        response = AvailabilityResponse(
            volunteer_id=volunteer.id,
            period_start=period_start,
            answered_dates=sorted(seen) if seen else None,
            submitted_at=utcnow(),
        )
        session.add(response)
        session.flush()
    elif response.answered_dates is not None:
        response.answered_dates = sorted(seen.union(response.answered_dates))

    stale_days: list[date] = []
    for item in payload.days:
        kinds = {
            half_day: normalized.get((item.date, half_day), ("unavailable", None, None, None))
            for half_day in HALF_DAYS
        }
        _, morning_start, morning_end, morning_site = kinds[HALF_DAY_MORNING]
        _, afternoon_start, afternoon_end, afternoon_site = kinds[HALF_DAY_AFTERNOON]
        schedule = (
            schedule_for(site_hours[morning_site], item.date.weekday())
            if morning_site and morning_site == afternoon_site else None
        )
        previous_sites = {
            row.site or DEFAULT_SITE
            for half in HALF_DAYS
            if (row := existing.get((item.date, half))) is not None
        }
        eligible = (
            schedule is not None
            and morning_start is not None and morning_end is not None
            and afternoon_start is not None and afternoon_end is not None
            and meal_is_allowed(
                TimeWindow(morning_start, morning_end),
                TimeWindow(afternoon_start, afternoon_end),
                schedule,
            )
        )
        if not eligible or previous_sites != {morning_site}:
            stale_days.append(item.date)

        for half_day in HALF_DAYS:
            kind, start, end, site = kinds[half_day]
            row = existing.get((item.date, half_day))
            if kind == "unavailable":
                if row is not None:
                    session.delete(row)
                continue
            if row is None:
                row = DayAvailability(
                    response_id=response.id,
                    day_date=item.date,
                    half_day=half_day,
                    kind=kind,
                )
                session.add(row)
            row.kind = kind
            row.start_time = start
            row.end_time = end
            row.site = site

    if stale_days:
        session.execute(
            delete(MealExclusion).where(
                MealExclusion.volunteer_id == volunteer.id,
                MealExclusion.day_date.in_(stale_days),
            )
        )

    response.submitted_at = utcnow()
    session.commit()

    fresh = session.scalar(
        select(AvailabilityResponse)
        .where(AvailabilityResponse.id == response.id)
        .options(selectinload(AvailabilityResponse.days))
        .execution_options(populate_existing=True)
    )
    assert fresh is not None
    return fresh


def build_week_view(
    session: Session,
    period_start: date,
    today: date,
    *,
    site: str,
    include_inactive: bool = False,
) -> WeekViewOut:
    validate_period_start(period_start)
    ensure_known_site(site)
    starts = admin_period_options(today)
    current_start = admin_current_period_start(today)

    query = select(Volunteer).order_by(
        Volunteer.last_name.asc(), Volunteer.first_name.asc(), Volunteer.created_at.asc()
    )
    if not include_inactive:
        query = query.where(Volunteer.is_active.is_(True))
    volunteers = session.scalars(query).all()
    volunteer_ids = [volunteer.id for volunteer in volunteers]

    responses: dict[UUID, AvailabilityResponse] = {}
    week_dates = period_days(period_start)
    opening_hours = load_opening_hours(session, site)
    excluded_meals: set[tuple[UUID, date]] = set()
    if volunteer_ids:
        rows = session.scalars(
            select(AvailabilityResponse)
            .where(
                AvailabilityResponse.period_start == period_start,
                AvailabilityResponse.volunteer_id.in_(volunteer_ids),
            )
            .options(selectinload(AvailabilityResponse.days))
        ).all()
        responses = {row.volunteer_id: row for row in rows}

        exclusions = session.scalars(
            select(MealExclusion).where(
                MealExclusion.volunteer_id.in_(volunteer_ids),
                MealExclusion.day_date.in_(week_dates),
            )
        ).all()
        excluded_meals = {
            (exclusion.volunteer_id, exclusion.day_date) for exclusion in exclusions
        }

    week_rows: list[WeekVolunteerOut] = []
    for volunteer in volunteers:
        response = responses.get(volunteer.id)
        answered_dates = _answered_dates(response, week_dates)
        day_rows: dict[date, list[DayAvailability]] = {}
        for row in response.days if response else []:
            day_rows.setdefault(row.day_date, []).append(row)
        days: list[WeekDayOut] = []
        for day_date in week_dates:
            # Le planning d'un site ne retient que les demi-journées déclarées sur ce site.
            rows = [
                row
                for row in day_rows.get(day_date, [])
                if (row.site or DEFAULT_SITE) == site
            ]
            schedule = schedule_for(opening_hours, day_date.weekday()) or DEFAULT_OPENING
            by_half = {row.half_day: row for row in rows}
            morning = recorded_presence(by_half.get(HALF_DAY_MORNING), schedule)
            afternoon = recorded_presence(by_half.get(HALF_DAY_AFTERNOON), schedule)
            presences = [window for window in (morning, afternoon) if window is not None]
            eligible = meal_is_allowed(morning, afternoon, schedule)
            start = end = None
            if day_date not in answered_dates:
                status = "unanswered"
            elif not presences:
                status = "unavailable"
            else:
                status = "all_day" if eligible else "slot"
                if not eligible or any(row.kind == "slot" for row in rows):
                    start = min(window.open_time for window in presences)
                    end = max(window.close_time for window in presences)
            days.append(
                WeekDayOut(
                    date=day_date,
                    weekday=day_date.weekday(),
                    status=status,  # type: ignore[arg-type]
                    start=start,
                    end=end,
                    matin=WeekPresenceOut(start=morning.open_time, end=morning.close_time)
                    if morning else None,
                    apres_midi=WeekPresenceOut(start=afternoon.open_time, end=afternoon.close_time)
                    if afternoon else None,
                    meal_eligible=eligible,
                    meal_excluded=(
                        eligible
                        and (volunteer.id, day_date) in excluded_meals
                    ),
                )
            )
        week_rows.append(
            WeekVolunteerOut(
                id=volunteer.id,
                name=volunteer.name,
                first_name=volunteer.first_name,
                last_name=volunteer.last_name,
                email=volunteer.email,
                is_active=volunteer.is_active,
                submitted=response is not None,
                days=days,
            )
        )

    period_options = [
        PeriodOptionOut(
            start=start,
            end=period_end(start),
            is_current=start == current_start,
        )
        for start in starts
    ]
    return WeekViewOut(
        period_start=period_start,
        period_end=period_end(period_start),
        today=today,
        site=site,  # type: ignore[arg-type]
        opening_hours=opening_hours_out(opening_hours),
        options=period_options,
        volunteers=week_rows,
    )

