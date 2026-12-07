import { Check, Circle } from 'lucide-react';
import { cn } from '../../utils/cn';

interface PasswordRule {
  label: string;
  met: boolean;
}

export function PasswordStrengthIndicator({ password }: { password: string }) {
  const rules: PasswordRule[] = [
    { label: 'At least 8 characters', met: password.length >= 8 },
    { label: 'One uppercase letter (A-Z)', met: /[A-Z]/.test(password) },
    { label: 'One lowercase letter (a-z)', met: /[a-z]/.test(password) },
    { label: 'One number (0-9)', met: /[0-9]/.test(password) },
    { label: 'One special character (!@#$...)', met: /[^A-Za-z0-9]/.test(password) },
  ];

  return (
    <ul
      aria-label="Password strength requirements"
      className="grid gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-2"
    >
      {rules.map((rule) => (
        <li
          key={rule.label}
          className={cn(
            'flex items-center gap-1.5 transition-colors',
            rule.met ? 'font-medium text-brand-700' : 'text-slate-500',
          )}
        >
          {rule.met ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
          ) : (
            <Circle className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
          )}
          <span>{rule.label}</span>
        </li>
      ))}
    </ul>
  );
}
