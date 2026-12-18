import { useCallback, useState } from 'react';
import type { z } from 'zod';
import { ApiError } from '../services/api';

/**
 * Validates form values with the same Zod schema the server uses, and merges server-side
 * field errors into the same structure.
 */
export function useFormErrors() {
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = useCallback(
    <T extends z.ZodType>(schema: T, values: unknown): z.infer<T> | null => {
      const result = schema.safeParse(values);
      if (result.success) {
        setErrors({});
        return result.data;
      }
      const next: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.map(String).join('.') || 'form';
        next[key] ??= issue.message;
      }
      setErrors(next);
      return null;
    },
    [],
  );

  const fromServer = useCallback((error: unknown): boolean => {
    if (
      error instanceof ApiError &&
      error.code === 'VALIDATION_ERROR' &&
      error.details.length > 0
    ) {
      setErrors(error.fieldErrors());
      return true;
    }
    return false;
  }, []);

  const clear = useCallback(() => setErrors({}), []);

  return { errors, setErrors, validate, fromServer, clear };
}
