import Link from 'next/link';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { loadServerEnv } from '@/env';

export function supportEmail() {
  return loadServerEnv().SUPPORT_EMAIL;
}

/** A policy or guide: Markdown with `{{support}}` swapped for the support address. */
export function DocumentPage({
  title,
  body,
  updated,
}: {
  title: string;
  body: string;
  updated?: string;
}) {
  const email = supportEmail();
  const text = body.replaceAll(
    '{{support}}',
    email ? `[${email}](mailto:${email})` : 'our [support page](/support)',
  );
  return (
    <article className="flex max-w-prose flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-title font-semibold">{title}</h1>
        {updated && <p className="text-small text-muted">Last updated {updated}</p>}
      </header>
      <div className="statement document flex flex-col gap-3 text-body">
        <Markdown
          remarkPlugins={[remarkGfm]}
          urlTransform={(url) => (/^(https?:|mailto:|#|\/)/i.test(url) ? url : '')}
          components={{
            a: ({ href = '', children }) =>
              href.startsWith('/') ? (
                <Link href={href}>{children}</Link>
              ) : (
                <a href={href}>{children}</a>
              ),
          }}
        >
          {text}
        </Markdown>
      </div>
    </article>
  );
}
