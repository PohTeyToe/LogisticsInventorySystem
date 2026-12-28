import { createContext } from 'react'

/** What the connected copy takes over from the waking preview: the place in the film and the open card. */
export interface Handover {
  elapsed: number
  paused: boolean
  rest: number
  card?: string
}

// One hand-off from the waking preview to the connected copy. Never persist across visits.
export const DockClock = createContext<Handover | undefined>(undefined)
