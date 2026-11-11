import { createContext, useContext } from 'react';

export const SessionContext = createContext({ actor: 'demo-analyst', workspace: 'treasury-us', role: 'analyst' });
export const useSession = () => useContext(SessionContext);