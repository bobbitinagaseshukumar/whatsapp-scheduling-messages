import { Check, Sparkles } from 'lucide-react';
import { cn } from '../../utils/cn';

interface PasswordRule {
  label: string;
  met: boolean;
}

export function PasswordStrengthIndicator({
  password,
  visible = true,
}: {
  password: string;
  visible?: boolean;
}) {
  if (!visible) {
    return null;
  }

  const rules: PasswordRule[] = [
    { label: 'One uppercase letter (A-Z)', met: /[A-Z]/.test(password) },
    { label: 'One lowercase letter (a-z)', met: /[a-z]/.test(password) },
    { label: 'One number (0-9)', met: /[0-9]/.test(password) },
    { label: 'One special character (!@#$...)', met: /[^A-Za-z0-9]/.test(password) },
    { label: 'At least 8 characters', met: password.length >= 8 },
  ];

  const metCount = rules.filter((rule) => rule.met).length;
  const nextIndex = rules.findIndex((rule) => !rule.met);
  const activeRule = nextIndex === -1 ? null : rules[nextIndex]!;
  const allMet = activeRule === null;

  return (
    <div
      aria-label="Password strength requirements"
      aria-live="polite"
      className={cn(
        'rounded-xl border px-3.5 py-2.5 text-xs transition-all duration-200',
        allMet
          ? 'border-brand-200 bg-brand-50/80 text-brand-800'
          : 'border-slate-200 bg-slate-50/90 text-slate-700',
      )}
    >
      <div className="mb-2 flex items-center gap-1.5" aria-hidden="true">
        {rules.map((rule, index) => (
          <span
            key={rule.label}
            className={cn(
              'h-1.5 flex-1 rounded-full transition-colors duration-200',
              rule.met ? 'bg-brand-500' : index === nextIndex ? 'bg-amber-300' : 'bg-slate-200',
            )}
          />
        ))}
        <span className="ml-1 shrink-0 text-[11px] font-semibold tabular-nums text-slate-500">
          {metCount}/{rules.length}
        </span>
      </div>

      {allMet ? (
        <div className="flex items-center gap-2 font-medium text-brand-700">
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white">
            <Check className="h-3 w-3" aria-hidden="true" />
          </span>
          <span>All password requirements met</span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-navy-900 text-[11px] font-bold text-white">
              {nextIndex + 1}
            </span>
            <span className="font-medium text-navy-900">{activeRule.label}</span>
          </div>
          {metCount > 0 && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-700">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Next
            </span>
          )}
        </div>
      )}
    </div>
  );
}
