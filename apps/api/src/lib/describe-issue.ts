import type { z } from 'zod';

/** First zod issue as "<path>: <message>" (or just the message for a top-level issue). */
export function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Invalid input';
  const path = issue.path.join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}
