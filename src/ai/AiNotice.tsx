import type { AiStatus } from './api';

/** Plain notice shown wherever AI drafts appear: what is sent, the free-tier data use, and today's use. */
export function AiNotice({ status }: { status: AiStatus }) {
  if (!status.enabled) return null;
  return (
    <p className="muted small">
      AI drafts only — you read, edit and approve before anything saves. Only first names and performance
      bands are sent for comments; lesson notes and questions send no pupil data. The free AI service may
      use what is sent to improve its products.
      {status.dailyCap > 0 && <> AI today: {status.usedToday} of {status.dailyCap} used.</>}
      {status.resting && <> AI is resting for today and returns by 9am tomorrow.</>}
    </p>
  );
}
