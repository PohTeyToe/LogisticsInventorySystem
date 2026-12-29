import '@testing-library/jest-dom'
import { beforeEach } from 'vitest'

// The floor plays the last days once in each visit. That has tests of its own, and the others start with today.
beforeEach(() => { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem('logistics-floor-played', 'yes') })
