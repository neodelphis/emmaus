import { createContext, useContext } from 'react'

export const PublicDemoContext = createContext(false)

export function usePublicDemo() {
  return useContext(PublicDemoContext)
}
