interface WorkflowStep {
  number: string;
  title: string;
  description: string;
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    number: '01',
    title: 'Create Your Account',
    description:
      'Register using your full name, email address, phone number, and a strong password.',
  },
  {
    number: '02',
    title: 'Verify Your Email',
    description: 'Complete email verification with a time-limited one-time passcode.',
  },
  {
    number: '03',
    title: 'Wait for Account Approval',
    description:
      'An administrator reviews your registration request and approves eligible accounts.',
  },
  {
    number: '04',
    title: 'Connect WhatsApp Business',
    description:
      'Authorize an eligible WhatsApp Business account through the official supported Meta connection flow.',
  },
  {
    number: '05',
    title: 'Create Your Schedule',
    description:
      'Select consented recipients, compose your message or template, and pick your date, time, and timezone.',
  },
  {
    number: '06',
    title: 'Automatic Processing',
    description:
      'The platform processes eligible scheduled messages automatically and records status updates.',
  },
];

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="border-b border-slate-200/80 bg-slate-50/70 py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold tracking-wider text-brand-700 uppercase">
            How It Works
          </p>
          <h2
            id="how-it-works-heading"
            className="mt-2 text-2xl font-bold tracking-tight text-navy-900 sm:text-4xl"
          >
            From Account Setup to Scheduled Dispatch
          </h2>
          <p className="mt-4 text-base text-slate-600">
            A structured onboarding and authorization workflow keeps every workspace isolated,
            approved, and aligned with official Meta standards.
          </p>
        </div>

        <ol className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {WORKFLOW_STEPS.map((step) => (
            <li
              key={step.number}
              className="relative rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
            >
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-white">
                {step.number}
              </span>
              <h3 className="mt-4 text-base font-semibold text-navy-900">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
