import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Model } from '../model';

export const ModelContext = createContext<Model | null>(null);

/** Re-renders the caller whenever the model changes. */
export function useModel(): Model {
  const model = useContext(ModelContext)!;
  useSyncExternalStore(model.subscribe, model.getVersion);
  return model;
}
