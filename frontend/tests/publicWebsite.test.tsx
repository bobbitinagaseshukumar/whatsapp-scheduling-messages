import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';

describe('Public Homepage & Navigation (Prompt 02/10)', () => {
  it('renders hero content, official Meta notice, and interactive product preview tabs', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    render(<App />);

    expect(
      screen.getByRole('heading', {
        name: /Schedule WhatsApp Messages\. Stay Connected\. Save Time\./i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Designed for eligible WhatsApp Business accounts using the official Meta WhatsApp Business Platform\./i,
      ),
    ).toBeInTheDocument();
    expect(document.title).toContain('WhatsApp Scheduler');

    expect(screen.getByText('Opted-In Renewal Cohort')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Message Composer/i }));
    expect(screen.getByText('Verified Business Number')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Schedule Timeline/i }));
    expect(screen.getByText('Scheduled Job Created in Database')).toBeInTheDocument();
  });

  it('navigates from Get Started and Login CTAs to auth routes', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    render(<App />);

    const header = screen.getByRole('banner');
    await user.click(within(header).getByRole('link', { name: 'Get Started' }));
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();

    await user.click(within(header).getByRole('link', { name: 'Login' }));
    expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
  });

  it('toggles mobile navigation menu, supports Escape, and closes on selection', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    render(<App />);

    const toggleButton = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggleButton);
    expect(screen.getByRole('button', { name: 'Close navigation menu' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const mobileNav = screen.getByLabelText('Mobile Navigation');
    expect(within(mobileNav).getByRole('link', { name: 'Features' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('Mobile Navigation')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open navigation menu' }));
    await user.click(
      within(screen.getByLabelText('Mobile Navigation')).getByRole('link', { name: 'FAQ' }),
    );
    expect(screen.queryByLabelText('Mobile Navigation')).not.toBeInTheDocument();
  });

  it('renders official Meta eligibility rules, coming-soon pricing, and interactive FAQ accordion', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    render(<App />);

    const whatsappSection = screen.getByRole('region', {
      name: /Built Strictly on the Official Meta WhatsApp Business Platform/i,
    });
    expect(
      within(whatsappSection).getByText(/A phone number alone cannot authorize message sending\./i),
    ).toBeInTheDocument();
    expect(
      within(whatsappSection).getByText(/Ordinary personal WhatsApp accounts are not supported\./i),
    ).toBeInTheDocument();

    expect(screen.getByText('Pricing Coming Soon')).toBeInTheDocument();
    expect(screen.getAllByText('Pricing to be announced')).toHaveLength(3);

    const personalQuestion = screen.getByRole('button', {
      name: /Can I connect an ordinary personal WhatsApp account\?/i,
    });
    expect(personalQuestion).toHaveAttribute('aria-expanded', 'false');
    await user.click(personalQuestion);
    expect(personalQuestion).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText(
        /Ordinary personal WhatsApp accounts are not supported through the official Meta WhatsApp Business Platform\./i,
      ),
    ).toBeVisible();

    personalQuestion.focus();
    await user.keyboard('{ArrowDown}');
    expect(
      screen.getByRole('button', { name: /Why does my account require administrator approval\?/i }),
    ).toHaveFocus();
  });

  it('navigates cleanly to Privacy, Terms, Contact, and About pages from the footer', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    render(<App />);

    const footer = screen.getByRole('contentinfo');
    await user.click(within(footer).getByRole('link', { name: 'Privacy Policy' }));
    expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument();

    await user.click(within(footer).getByRole('link', { name: 'Terms of Service' }));
    expect(screen.getByRole('heading', { name: 'Terms of Service' })).toBeInTheDocument();

    await user.click(within(footer).getByRole('link', { name: 'Contact' }));
    expect(
      screen.getByRole('heading', { name: /Contact & Platform Inquiries/i }),
    ).toBeInTheDocument();

    await user.click(within(footer).getByRole('link', { name: 'About' }));
    expect(
      screen.getByRole('heading', {
        name: /Built for Compliant, Multi-User WhatsApp Business Scheduling/i,
      }),
    ).toBeInTheDocument();
  });

  it('navigates cleanly from Final CTA and Pricing CTAs to target routes', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/');
    render(<App />);

    const finalCta = screen.getByRole('region', {
      name: /Make Your WhatsApp Communication Smarter\./i,
    });
    await user.click(within(finalCta).getByRole('link', { name: 'Create Your Account' }));
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();

    window.history.pushState({}, '', '/pricing');
    render(<App />);
    const pricingSection = screen.getByRole('region', {
      name: /Transparent Plans Coming Soon/i,
    });
    await user.click(within(pricingSection).getByRole('link', { name: 'Contact Platform Team' }));
    expect(
      screen.getByRole('heading', { name: /Contact & Platform Inquiries/i }),
    ).toBeInTheDocument();
  });

  it('resets scroll position to top when clicking Create Your Account or Login from scrolled landing sections', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    document.documentElement.scrollTop = 2800;

    window.history.pushState({}, '', '/');
    render(<App />);

    const finalCta = screen.getByRole('region', {
      name: /Make Your WhatsApp Communication Smarter\./i,
    });
    await user.click(within(finalCta).getByRole('link', { name: 'Create Your Account' }));
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(scrollSpy).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    expect(document.documentElement.scrollTop).toBe(0);

    document.documentElement.scrollTop = 900;
    const footer = screen.getByRole('contentinfo');
    await user.click(within(footer).getByRole('link', { name: 'Login' }));
    expect(screen.getByRole('heading', { name: 'Sign in to your account' })).toBeInTheDocument();
    expect(document.documentElement.scrollTop).toBe(0);

    scrollSpy.mockRestore();
  });
});
