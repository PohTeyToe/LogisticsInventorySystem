import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import KpiCard from '../KpiCard'

describe('KpiCard', () => {
  const defaultProps = {
    label: 'Total Items',
    value: '1,234',
    icon: <span data-testid="icon">icon</span>,
    variant: 'teal' as const,
  }

  it('renders the label', () => {
    render(<KpiCard {...defaultProps} />)
    expect(screen.getByText('Total Items')).toBeInTheDocument()
  })

  it('renders the value', () => {
    render(<KpiCard {...defaultProps} />)
    expect(screen.getByText('1,234')).toBeInTheDocument()
  })

  it('renders the icon', () => {
    render(<KpiCard {...defaultProps} />)
    expect(screen.getByTestId('icon')).toBeInTheDocument()
  })

  it('renders the note', () => {
    render(<KpiCard {...defaultProps} note="in 6 categories" />)
    expect(screen.getByText('in 6 categories')).toBeInTheDocument()
  })

  it('applies animation delay style', () => {
    const { container } = render(<KpiCard {...defaultProps} delay={200} />)
    const card = container.firstElementChild as HTMLElement
    expect(card.style.animationDelay).toBe('200ms')
  })
})
