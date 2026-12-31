import { createContext } from 'react';

/** Whether the app on screen has no side bar (docs/design/desk.md, Apps without a side bar). Read it with `useNoSide`. */
export const NoSideContext = createContext(false);
