import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AppRoutes, createQueryClient } from '../../src/App'
import { resetMockDb } from '../msw/handlers'

function LocationProbe() {
  const location = useLocation()
  return (
    <output data-testid="current-location" hidden>
      {location.pathname}
      {location.search}
    </output>
  )
}

export function renderApp(options: { initialPath?: string; userEmail?: string } = {}) {
  const { initialPath = '/tickets', userEmail } = options
  resetMockDb(userEmail)
  const queryClient = createQueryClient()

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <LocationProbe />
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
