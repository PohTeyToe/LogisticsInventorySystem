import { useState, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth';
import { createQueryClient } from '../lib/queryClient';
import { SignalRProvider } from './SignalRContext';

/** The cache and live connection of one user. The next user in this tab gets new ones. */
export default function UserSession({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return <Session key={user?.guest ? `guest ${user.tenantId}` : user?.email}>{children}</Session>;
}

function Session({ children }: { children: ReactNode }) {
  const [queries] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queries}>
      <SignalRProvider>{children}</SignalRProvider>
    </QueryClientProvider>
  );
}
