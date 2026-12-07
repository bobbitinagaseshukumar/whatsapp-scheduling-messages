import { ChevronDown } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../../utils/cn';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'what-is-platform',
    question: 'What is WhatsApp Scheduler?',
    answer:
      'WhatsApp Scheduler is a multi-user web platform designed to help approved accounts organize consented contacts, connect an eligible WhatsApp Business account via Meta, schedule messages for future dates and times, and track available delivery updates from a single dashboard.',
  },
  {
    id: 'schedule-future-date',
    question: 'Can I schedule messages for a future date?',
    answer:
      'Yes. You can choose a future date, time, and timezone for eligible messages. Past dates and times are rejected, and schedules are stored accurately in UTC for processing.',
  },
  {
    id: 'multiple-recipients',
    question: 'Can I send messages to multiple recipients?',
    answer:
      'Yes. You can select multiple saved contacts, choose a saved contact group, or specify eligible numbers, creating individual scheduled jobs per recipient while respecting opt-in consent.',
  },
  {
    id: 'need-business-account',
    question: 'Do I need a WhatsApp Business account?',
    answer:
      'Yes. Sending messages requires an eligible WhatsApp Business account connected through the official Meta WhatsApp Business Platform authorization flow. Entering a phone number alone is not sufficient.',
  },
  {
    id: 'personal-whatsapp-account',
    question: 'Can I connect an ordinary personal WhatsApp account?',
    answer:
      'No. Ordinary personal WhatsApp accounts are not supported through the official Meta WhatsApp Business Platform. This platform does not use unofficial WhatsApp Web automation, QR scraping, or personal-account browser sessions.',
  },
  {
    id: 'admin-approval',
    question: 'Why does my account require administrator approval?',
    answer:
      'After verifying your email address, an administrator reviews your registration request to prevent abuse, maintain platform integrity, and ensure approved users operate compliant messaging workflows.',
  },
  {
    id: 'automatic-sending',
    question: 'Are messages sent automatically?',
    answer:
      'Once your account is approved and an eligible WhatsApp Business connection is authorized, due scheduled jobs are processed automatically through the backend and automation dispatcher. Actual delivery remains subject to Meta policies, template rules, recipient consent, and network conditions.',
  },
  {
    id: 'edit-cancel',
    question: 'Can I edit or cancel scheduled messages?',
    answer:
      'Yes, pending scheduled messages can be edited or cancelled before processing begins. Once a job enters active dispatch or has already been submitted to Meta, cancellation is no longer possible.',
  },
  {
    id: 'timezones',
    question: 'Does the platform support different timezones?',
    answer:
      'Yes. You can select your preferred timezone when composing a schedule. Timestamps are converted and stored in UTC with daylight-saving awareness and converted back to your timezone for display.',
  },
  {
    id: 'account-security',
    question: 'How is my account information protected?',
    answer:
      'Each user workspace is isolated so one user cannot access another user’s contacts, WhatsApp connections, or message history. Passwords are hashed securely, sensitive WhatsApp credentials are encrypted server-side, and tokens are never stored in browser local storage.',
  },
];

export function FAQSection() {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    const lastIndex = FAQ_ITEMS.length - 1;
    let targetIndex: number | null = null;

    if (event.key === 'ArrowDown') {
      targetIndex = index === lastIndex ? 0 : index + 1;
    } else if (event.key === 'ArrowUp') {
      targetIndex = index === 0 ? lastIndex : index - 1;
    } else if (event.key === 'Home') {
      targetIndex = 0;
    } else if (event.key === 'End') {
      targetIndex = lastIndex;
    }

    if (targetIndex !== null) {
      event.preventDefault();
      buttonRefs.current[targetIndex]?.focus();
    }
  };

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="border-b border-slate-200/80 bg-white py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="text-xs font-semibold tracking-wider text-brand-700 uppercase">FAQ</p>
          <h2
            id="faq-heading"
            className="mt-2 text-2xl font-bold tracking-tight text-navy-900 sm:text-4xl"
          >
            Frequently Asked Questions
          </h2>
          <p className="mt-4 text-base text-slate-600">
            Clear answers on onboarding, approval, WhatsApp Business eligibility, and scheduling.
          </p>
        </div>

        <div className="mt-10 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {FAQ_ITEMS.map((item, index) => {
            const isOpen = openId === item.id;
            const buttonId = `faq-trigger-${item.id}`;
            const panelId = `faq-panel-${item.id}`;

            return (
              <div key={item.id}>
                <h3>
                  <button
                    ref={(el) => {
                      buttonRefs.current[index] = el;
                    }}
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenId(isOpen ? null : item.id)}
                    onKeyDown={(event) => handleKeyDown(index, event)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-5 text-left text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600 sm:px-6 sm:text-base cursor-pointer"
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        'h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200',
                        isOpen && 'rotate-180 text-brand-600',
                      )}
                    />
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  hidden={!isOpen}
                  className={cn(
                    'px-5 pb-5 text-sm leading-relaxed text-slate-600 sm:px-6',
                    !isOpen && 'hidden',
                  )}
                >
                  {item.answer}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
