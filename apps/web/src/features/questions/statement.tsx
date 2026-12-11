import Markdown from 'react-markdown';

/**
 * A question's statement. Markdown, never HTML: react-markdown shows raw HTML as
 * text unless told otherwise, and links can't run scripts (AC-PRAC-2.2).
 */
export function Statement({ text }: { text: string }) {
  return (
    <div className="statement flex flex-col gap-3 text-body">
      <Markdown urlTransform={(url) => (/^(https?:|mailto:|#|\/)/i.test(url) ? url : '')}>
        {text}
      </Markdown>
    </div>
  );
}
