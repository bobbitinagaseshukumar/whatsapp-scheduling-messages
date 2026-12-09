import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { Badge, Button, Dropdown, Input, Modal, Select, Table } from '../src/components/common';
import {
  applyRuntimeFirebaseConfig,
  getResolvedFirebaseClientConfig,
  hasRuntimeFirebaseConfigOverride,
  isFirebaseClientConfigured,
  parseFrontendEnv,
} from '../src/config/env';
import { ADMIN_ROUTES, AUTH_ROUTES, PUBLIC_ROUTES, USER_ROUTES } from '../src/constants/routes';

describe('Design System Components', () => {
  it('renders Button with loading and disabled semantics', () => {
    render(<Button isLoading>Saving</Button>);
    const button = screen.getByRole('button', { name: 'Saving' });
    expect(button).toBeDisabled();
  });

  it('renders Input with accessible label and error feedback', () => {
    render(<Input label="Business Email" error="Valid email is required" />);
    const input = screen.getByLabelText('Business Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Valid email is required')).toBeInTheDocument();
  });

  it('renders Select and Dropdown cleanly', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <div>
        <Select
          label="Timezone"
          defaultValue="UTC"
          options={[
            { value: 'UTC', label: 'UTC' },
            { value: 'Asia/Kolkata', label: 'Asia/Kolkata' },
          ]}
        />
        <Dropdown
          triggerLabel="Actions"
          items={[{ id: 'cancel', label: 'Cancel Schedule', onSelect }]}
        />
      </div>,
    );

    expect(screen.getByLabelText('Timezone')).toHaveValue('UTC');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cancel Schedule' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('renders Modal when open and closes on button click', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Modal isOpen onClose={onClose} title="Confirm Action">
        <p>Modal content</p>
      </Modal>,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close modal' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders Table and Badge components', () => {
    render(
      <Table
        columns={[
          { key: 'name', header: 'Module', render: (row) => row.name },
          {
            key: 'status',
            header: 'Status',
            render: (row) => <Badge tone="success">{row.status}</Badge>,
          },
        ]}
        data={[{ id: '1', name: 'Health API', status: 'Ready' }]}
        rowKey={(row) => row.id}
      />,
    );

    expect(screen.getByText('Health API')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
  });
});

describe('Frontend environment & planned route map', () => {
  it('parses default frontend environment configuration safely', () => {
    const config = parseFrontendEnv({});
    expect(config.VITE_APP_NAME).toBe('WhatsApp Scheduler');
    expect(config.VITE_API_BASE_URL).toBe('http://localhost:4000/api/v1');
  });

  it('defines all planned public, auth, admin, and user routes', () => {
    expect(PUBLIC_ROUTES.HOME).toBe('/');
    expect(AUTH_ROUTES.VERIFY_EMAIL).toBe('/verify-email');
    expect(ADMIN_ROUTES.APPROVALS).toBe('/admin/approvals');
    expect(USER_ROUTES.WHATSAPP).toBe('/dashboard/whatsapp');
    expect(USER_ROUTES.SCHEDULE).toBe('/dashboard/schedule');
  });

  it('renders the Prompt 01 Foundation Status view at /platform-status and reports unconfigured Firebase client state', () => {
    window.history.pushState({}, '', '/platform-status');
    render(<App />);
    expect(
      screen.getByRole('heading', { name: 'WhatsApp Scheduler Platform Foundation' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Frontend Firebase Authentication (Browser SDK)')).toBeInTheDocument();
    expect(screen.getByText('not_configured')).toBeInTheDocument();
  });

  it('hydrates Firebase Web config at runtime when VITE_FIREBASE_* env vars are absent at build time', () => {
    expect(hasRuntimeFirebaseConfigOverride()).toBe(false);
    applyRuntimeFirebaseConfig({
      apiKey: 'AIzaRuntimePublicKey',
      projectId: 'runtime-wa-proj',
    });

    expect(hasRuntimeFirebaseConfigOverride()).toBe(true);
    expect(isFirebaseClientConfigured(parseFrontendEnv({}))).toBe(true);
    expect(getResolvedFirebaseClientConfig(parseFrontendEnv({}))).toEqual({
      apiKey: 'AIzaRuntimePublicKey',
      authDomain: 'runtime-wa-proj.firebaseapp.com',
      projectId: 'runtime-wa-proj',
    });

    applyRuntimeFirebaseConfig(null);
    expect(hasRuntimeFirebaseConfigOverride()).toBe(false);
  });
});
