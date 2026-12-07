import {
  useId,
  useLayoutEffect,
} from 'react';

import {
  useClinicalDraftContext,
} from '../contexts/ClinicalDraftContext';

interface Options {
  dirty: boolean;
  saving?: boolean;
  uncertain?: boolean;
  enabled?: boolean;
}

export function useClinicalDraftGuard({
  dirty,
  saving = false,
  uncertain = false,
  enabled = true,
}: Options) {
  const draftId = useId();

  const {
    registerDraft,
    unregisterDraft,
    confirmNavigation,
    hasUnsavedChanges,
    isSaving,
  } = useClinicalDraftContext();

  useLayoutEffect(() => {
    if (!enabled) {
      unregisterDraft(draftId);
      return;
    }

    registerDraft(draftId, {
      dirty,
      saving,
      uncertain,
    });
  }, [
    draftId,
    dirty,
    saving,
    uncertain,
    enabled,
    registerDraft,
    unregisterDraft,
  ]);

  useLayoutEffect(() => {
    return () => {
      unregisterDraft(draftId);
    };
  }, [
    draftId,
    unregisterDraft,
  ]);

  return {
    confirmNavigation,
    hasUnsavedChanges,
    isSaving,
  };
}
