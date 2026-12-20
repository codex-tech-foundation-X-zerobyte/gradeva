import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import type { SchoolRow, StepProps } from './shared';
import { Branding, ClassesAndTerms, GradingStep, Subjects } from './StepsA';
import { Fees, Payments, Staff, Students } from './StepsB';

const STEPS: { title: string; Component: (p: StepProps) => ReactElement }[] = [
  { title: 'Branding', Component: Branding },
  { title: 'Classes and terms', Component: ClassesAndTerms },
  { title: 'Subjects', Component: Subjects },
  { title: 'Grading', Component: GradingStep },
  { title: 'Fees', Component: Fees },
  { title: 'Payment methods', Component: Payments },
  { title: 'Staff and roles', Component: Staff },
  { title: 'Students and parents', Component: Students },
];

export function SetupWizard() {
  const { school } = useSchool();
  const [row, setRow] = useState<SchoolRow | null>(null);
  const [step, setStep] = useState(0);

  const load = useCallback(async () => {
    if (!school) return;
    const { data } = await supabase.from('schools').select('*').eq('id', school.id).single();
    setRow(data as SchoolRow);
    return data as SchoolRow;
  }, [school]);

  useEffect(() => { load().then((r) => r && setStep(Math.min(Math.max((Number(r.setup_step) || 1) - 1, 0), STEPS.length - 1))); }, [load]);

  if (!row) return <p>Loading...</p>;
  const { Component, title } = STEPS[step];
  const go = async (to: number) => {
    setStep(to);
    if (to + 1 > row.setup_step) await supabase.from('schools').update({ setup_step: to + 1 }).eq('id', row.id);
  };

  return (
    <div>
      <div className="stepper" aria-label="Setup progress">
        {STEPS.map((s, i) => <button key={s.title} className={i === step ? 'on' : ''} onClick={() => setStep(i)} disabled={i + 1 > row.setup_step}>{i + 1}. {s.title}</button>)}
      </div>
      <h2>{title}</h2>
      <div className="card"><Component school={row} refresh={async () => { await load(); }} next={() => go(Math.min(step + 1, STEPS.length - 1))} back={() => setStep(Math.max(step - 1, 0))} /></div>
    </div>
  );
}
