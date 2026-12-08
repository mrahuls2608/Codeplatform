'use client';

import { Plus, Save, Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { Dialog, DialogClose } from '@/ui/dialog';
import { Field } from '@/ui/field';
import { Menu } from '@/ui/menu';
import { Notice } from '@/ui/notice';
import { Tabs } from '@/ui/tabs';
import { TextInput } from '@/ui/text-input';
import { useToast } from '@/ui/toast';
import { PreviewSection } from './design-preview';

/** Every phase 0 component in all its states (docs/components.md, rule 6). */
export function ComponentGallery() {
  return (
    <div className="flex flex-col gap-12">
      <ButtonExamples />
      <FormExample />
      <BadgeExamples />
      <NoticeExamples />
      <DialogExample />
      <MenuExample />
      <TabsExample />
      <ToastExample />
    </div>
  );
}

function ButtonExamples() {
  const [clicks, setClicks] = useState(0);
  const [saving, setSaving] = useState(false);

  return (
    <PreviewSection title="Button">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => setClicks((n) => n + 1)}>
          Submit
        </Button>
        <Button>Run</Button>
        <Button variant="quiet">Reset</Button>
        <Button variant="danger" icon={Trash2}>
          Delete question
        </Button>
        <Button icon={Plus} size="sm">
          Add test
        </Button>
        <Button disabled>Disabled</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          icon={Save}
          loading={saving}
          onClick={() => setClicks((n) => n + 1)}
          data-testid="loading-button"
        >
          Save draft
        </Button>
        <Button size="sm" onClick={() => setSaving((s) => !s)}>
          {saving ? 'Stop loading' : 'Show loading'}
        </Button>
      </div>
      <p className="text-small text-muted" aria-live="polite">
        Clicked <span data-testid="click-count">{clicks}</span> times
      </p>
    </PreviewSection>
  );
}

function FormExample() {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Enter a contest name.');
      setSaved(false);
      nameRef.current?.focus();
      return;
    }
    setError(undefined);
    setSaved(true);
  };

  return (
    <PreviewSection title="Field and TextInput">
      <form noValidate onSubmit={submit} className="flex max-w-form flex-col gap-4">
        <Field label="Contest name" hint="People see this on the contest page." error={error}>
          <TextInput
            ref={nameRef}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              // Clear the error as soon as it's fixed, so nothing moves on blur.
              if (error && e.target.value.trim()) setError(undefined);
            }}
            onBlur={() => {
              if (!name.trim()) setError('Enter a contest name.');
            }}
          />
        </Field>
        <Field label="Website" optional>
          <TextInput type="url" placeholder="https://" />
        </Field>
        <Field label="Contest account">
          <TextInput value="VIIT Coding Club" disabled readOnly />
        </Field>
        <div>
          <Button type="submit" variant="primary">
            Save contest
          </Button>
        </div>
        {saved && <p className="text-compact text-success">Saved.</p>}
      </form>
    </PreviewSection>
  );
}

function BadgeExamples() {
  return (
    <PreviewSection title="Badge">
      <div className="flex flex-wrap gap-2">
        <Badge tone="success">Accepted</Badge>
        <Badge tone="warning">Running</Badge>
        <Badge tone="danger">Wrong answer</Badge>
        <Badge tone="info">Upcoming</Badge>
        <Badge>Judge error</Badge>
        <Badge tone="success">Easy</Badge>
        <Badge tone="warning">Medium</Badge>
        <Badge tone="danger">Hard</Badge>
      </div>
    </PreviewSection>
  );
}

function NoticeExamples() {
  return (
    <PreviewSection title="Notice">
      <div className="flex max-w-form flex-col gap-3">
        <Notice title="Doesn't change your rating">
          Club contests are for practice. Only weekly contests are rated.
        </Notice>
        <Notice tone="success" title="Contest published">
          Registration is open until Fri 11 Dec, 18:00 IST.
        </Notice>
        <Notice tone="warning" title="You're offline" action={<Button size="sm">Try again</Button>}>
          Your code is saved in this browser.
        </Notice>
        <Notice tone="danger" title="This contest is full">
          The organizer may add places.
        </Notice>
      </div>
    </PreviewSection>
  );
}

function DialogExample() {
  const [result, setResult] = useState('No choice yet');
  return (
    <PreviewSection title="Dialog">
      <div className="flex items-center gap-4">
        <Dialog
          trigger={<Button variant="secondary">Cancel contest…</Button>}
          title="Cancel Friday Code Sprint?"
          description="24 registered people will be told by email. This can't be undone."
          actions={
            <>
              <DialogClose asChild>
                <Button onClick={() => setResult('Kept')}>Keep contest</Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="danger" onClick={() => setResult('Cancelled')}>
                  Cancel contest
                </Button>
              </DialogClose>
            </>
          }
        />
        <p className="text-small text-muted" data-testid="dialog-result">
          {result}
        </p>
      </div>
    </PreviewSection>
  );
}

function MenuExample() {
  const [chosen, setChosen] = useState('Personal');
  return (
    <PreviewSection title="Menu">
      <div className="flex items-center gap-4">
        <Menu
          align="start"
          trigger={<Button>Account: {chosen}</Button>}
          items={[
            { type: 'label', label: 'Switch account' },
            { label: 'Personal', onSelect: () => setChosen('Personal') },
            { label: 'VIIT Coding Club', onSelect: () => setChosen('VIIT Coding Club') },
            { label: 'Acme (waiting for approval)', onSelect: () => undefined, disabled: true },
            { type: 'separator' },
            { label: 'Sign out', onSelect: () => setChosen('Signed out'), danger: true },
          ]}
        />
      </div>
    </PreviewSection>
  );
}

function TabsExample() {
  return (
    <PreviewSection title="Tabs">
      <Tabs
        label="Contest"
        tabs={[
          { value: 'overview', label: 'Overview', content: <p>About this contest.</p> },
          {
            value: 'questions',
            label: 'Questions',
            content: <p>Questions appear when it starts.</p>,
          },
          { value: 'leaderboard', label: 'Leaderboard', content: <p>No submissions yet.</p> },
        ]}
      />
    </PreviewSection>
  );
}

function ToastExample() {
  const toast = useToast();
  const listRef = useRef<HTMLUListElement>(null);
  const [tests, setTests] = useState(['Sample 1', 'Sample 2', 'Edge: empty list']);

  const remove = (name: string) => {
    const before = tests;
    setTests(tests.filter((t) => t !== name));
    // The focused button is gone with its row; keep focus on the list.
    listRef.current?.focus();
    toast({
      title: `Removed "${name}"`,
      action: {
        label: 'Undo',
        altText: 'Add the test again from the tests table',
        onClick: () => setTests(before),
      },
    });
  };

  return (
    <PreviewSection title="Toast">
      <ul
        ref={listRef}
        tabIndex={-1}
        aria-label="Tests"
        className="flex max-w-form flex-col divide-y divide-line rounded-panel border border-line bg-surface"
      >
        {tests.map((name) => (
          <li key={name} className="flex items-center justify-between px-4 py-2">
            <span>{name}</span>
            <Button size="sm" variant="quiet" icon={Trash2} onClick={() => remove(name)}>
              Remove <span className="sr-only">{name}</span>
            </Button>
          </li>
        ))}
      </ul>
    </PreviewSection>
  );
}
