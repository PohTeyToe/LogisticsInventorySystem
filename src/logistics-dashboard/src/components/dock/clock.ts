import { createContext } from 'react'

// One hand-off from the waking preview to the connected copy. Never persist across visits.
export const DockClock = createContext<{ elapsed: number; paused: boolean; rest: number } | undefined>(
  undefined,
)
