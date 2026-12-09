'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { TextInput, type TextInputProps } from '@/ui/text-input';

/**
 * A password input with a Show button, so people can check what they typed
 * on a phone. Stays a password field for password managers.
 */
export function PasswordInput(props: Omit<TextInputProps, 'type'>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <div className="relative">
      <TextInput
        {...props}
        type={visible ? 'text' : 'password'}
        spellCheck={false}
        autoCapitalize="none"
        className="pr-20"
      />
      <button
        type="button"
        aria-pressed={visible}
        onClick={() => setVisible((v) => !v)}
        className="absolute inset-y-1 right-1 inline-flex cursor-pointer items-center gap-1 rounded-control px-2 text-small font-medium text-accent hover:bg-sunken"
      >
        <Icon aria-hidden="true" size={16} strokeWidth={1.75} />
        Show<span className="sr-only"> password</span>
      </button>
    </div>
  );
}
