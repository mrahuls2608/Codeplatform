import type { Route } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { Suspense } from 'react';
import { AccountArea, type SwitchTarget } from '@/features/auth/account-area';
import { VerifyBanner } from '@/features/auth/verify-banner';
import { Notice } from '@/ui/notice';
import { HeroScene } from './hero-scene';
import { LandingMotion } from './landing-motion';
import { ModeBar } from './mode-bar';
import { PhoneDemo } from './phone-demo';
import { Race } from './race';
import s from './landing.module.css';
import clubs from './images/clubs.jpg';
import companies from './images/companies.jpg';
import contest from './images/contest.jpg';
import hiringReport from './images/hiring-report.jpg';
import learners from './images/learners.jpg';
import mockTest from './images/mock-test.jpg';
import practice from './images/practice.jpg';

export type LandingViewer = {
  username: string;
  isAdmin: boolean;
  isReviewer: boolean;
  workspaces: SwitchTarget[];
  unverifiedEmail: string | null;
} | null;

const appLinks = [
  ['/questions', 'Questions'],
  ['/contests', 'Contests'],
  ['/rankings', 'Rankings'],
  ['/mock-tests', 'Mock tests'],
] as const satisfies readonly (readonly [Route, string])[];

const footerLinks = [
  ['/guides', 'Guides'],
  ['/support', 'Support'],
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy'],
  ['/refunds', 'Refunds'],
] as const satisfies readonly (readonly [Route, string])[];

const statement =
  'Six languages. A real judge with hidden tests. Mock tests with a real clock. Weekly contests that move your rating. And companies who invite you when you’re ready.';
const highlighted = new Set([
  'Six',
  'languages.',
  'real',
  'judge',
  'Weekly',
  'contests',
  'companies',
]);

const steps = [
  {
    tone: s.p1,
    title: 'Practise until it’s accepted',
    text: 'Run against the examples, submit against hidden tests and see exactly what your code returned. Hints when you’re stuck, a solution once you’ve solved it.',
    image: practice,
    alt: 'The coding screen with an accepted answer',
    chip: <span className={`${s.chipv} ${s.cv1}`}>✓ Accepted · 3/3</span>,
  },
  {
    tone: s.p2,
    title: 'Beat the clock',
    text: 'Mock tests mix coding and multiple-choice questions under a real timer, then a report shows every answer and what to work on next.',
    image: mockTest,
    alt: 'A mock test with its timer',
    chip: <span className={`${s.chipv} ${s.cv2}`}>59:53</span>,
  },
  {
    tone: s.p3,
    title: 'Climb every week',
    text: 'Weekly rated contests with a live leaderboard move your rating and stars. Clubs run their own contests too.',
    image: contest,
    alt: 'A live contest leaderboard',
    chip: <span className={`${s.chipv} ${s.cv3}`}>#1 · +38 ★</span>,
  },
  {
    tone: s.p4,
    title: 'Get the invite',
    text: 'Companies send private hiring tests and read one clear report per candidate, then they decide.',
    image: hiringReport,
    alt: 'A hiring test report for a candidate',
    chip: <span className={`${s.chipv} ${s.cv4}`}>Invited by Acme Labs</span>,
  },
];

const audiences = [
  {
    kind: 'Learners',
    colour: 'var(--accent)',
    title: 'Practise with a friend',
    text: 'Daily streaks, hints and solutions.',
    image: learners,
    alt: 'Two people coding together at a laptop',
  },
  {
    kind: 'Clubs',
    colour: 'var(--accent-2)',
    title: 'Host your own contest',
    text: 'Live leaderboards for college events.',
    image: clubs,
    alt: 'A team coding together at a long table',
  },
  {
    kind: 'Companies',
    colour: 'var(--accent-3)',
    title: 'Hire on real code',
    text: 'Private tests and fair reports.',
    image: companies,
    alt: 'Two colleagues giving a high five',
  },
];

/** The public home page: a scroll-animated tour of CodePlatform. */
export function LandingPage({ viewer, deleted }: { viewer: LandingViewer; deleted: boolean }) {
  const start: Route = viewer ? '/questions' : '/signup';
  const startLabel = viewer ? 'Open questions' : 'Start free';

  return (
    <div data-style="landing" className={s.root}>
      <a href="#main" className={s.skip}>
        Skip to content
      </a>
      <div className={s.cur} data-lp="cur" aria-hidden="true" />
      <div className={s.ring} data-lp="ring" aria-hidden="true" />

      <header className={s.nav} data-lp="nav">
        <div className={`${s.in} ${s.navIn}`}>
          <Link href="/" className={`${s.logo} ${s.plain}`}>
            <span aria-hidden="true">&lt;/&gt;</span> CodePlatform
          </Link>
          <nav aria-label="Main" className={s.navLinks}>
            {appLinks.map(([href, label]) => (
              <Link key={href} href={href} className={s.plain}>
                {label}
              </Link>
            ))}
          </nav>
          <Suspense>
            <AccountArea
              username={viewer?.username ?? null}
              isAdmin={viewer?.isAdmin ?? false}
              isReviewer={viewer?.isReviewer ?? false}
              workspaces={viewer?.workspaces ?? []}
            />
          </Suspense>
        </div>
      </header>

      {(deleted || viewer?.unverifiedEmail) && (
        <div className={s.banner}>
          {deleted && (
            <div role="status">
              <Notice tone="success" title="Your account was deleted">
                Your personal data is gone. Thanks for practising with us.
              </Notice>
            </div>
          )}
          {viewer?.unverifiedEmail && (
            <Suspense>
              <VerifyBanner email={viewer.unverifiedEmail} />
            </Suspense>
          )}
        </div>
      )}

      <main id="main" tabIndex={-1}>
        <section className={s.hero} aria-labelledby="hero-title">
          <HeroScene className={s.canvas} />
          <div className={s.hcopy}>
            <div className={s.in}>
              <div className={s.col}>
                <span className={s.chip}>
                  <i aria-hidden="true" />
                  Weekly rated contests
                </span>
                <h1 id="hero-title" className={s.big}>
                  <span data-scramble="Code it.">Code it.</span>
                  <br />
                  <span className={s.l} data-scramble="Prove it.">
                    Prove it.
                  </span>
                  <br />
                  <span data-scramble="Get hired.">Get hired.</span>
                </h1>
                <div className={s.hside}>
                  <p>
                    Practise questions in six languages, beat the clock in mock tests, climb weekly
                    leaderboards and get invited by companies.
                  </p>
                  <div className={s.ctas}>
                    <Link href={start} className={s.btn} data-mag>
                      {startLabel} <span className={s.ar}>→</span>
                    </Link>
                    <a href="#how" className={s.ghost}>
                      See how it works
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className={s.mega} aria-hidden="true">
          <div className={s.row} data-marquee="1">
            <span className={s.o}>Practise</span>
            <span>
              <em />
            </span>
            <span className={s.g}>Compete</span>
            <span>
              <em />
            </span>
            <span className={s.o}>Get hired</span>
            <span>
              <em />
            </span>
            <span className={s.g}>Practise</span>
            <span>
              <em />
            </span>
            <span className={s.o}>Compete</span>
          </div>
          <div className={s.row} data-marquee="-1">
            <span className={s.r}>C++</span>
            <span className={s.o}>Python</span>
            <span className={s.b}>Java</span>
            <span className={s.o}>TypeScript</span>
            <span className={s.r}>JavaScript</span>
            <span className={s.o}>C</span>
            <span className={s.b}>Python</span>
            <span className={s.o}>Java</span>
          </div>
        </div>

        <section className={s.reveal} aria-labelledby="why-title">
          <div className={s.in}>
            <h2 id="why-title" className={s.lab}>
              Why CodePlatform
            </h2>
            <p data-lp="reveal">
              {statement.split(' ').map((word, i) => (
                <span key={i}>
                  <span className={s.w} data-hl={highlighted.has(word) ? '' : undefined}>
                    {word}
                  </span>{' '}
                </span>
              ))}
            </p>
          </div>
        </section>

        <section className={s.hz} id="how" data-lp="hz" aria-labelledby="how-title">
          <h2 id="how-title" className="sr-only">
            How it works
          </h2>
          <div className={s.st}>
            <ol className={s.track} data-lp="track" style={{ listStyle: 'none', margin: 0 }}>
              {steps.map((step, i) => (
                <li key={step.title} className={`${s.pan} ${step.tone}`} data-lp="pan">
                  <div>
                    <div className={s.num} aria-hidden="true">
                      0{i + 1}
                    </div>
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </div>
                  <div className={s.vis}>
                    <Image src={step.image} alt={step.alt} sizes="(max-width: 860px) 86vw, 540px" />
                    <span aria-hidden="true">{step.chip}</span>
                  </div>
                </li>
              ))}
            </ol>
            <div className={s.hzp} aria-hidden="true">
              <i data-lp="hzp" />
            </div>
          </div>
        </section>

        <section className={s.race} id="race" aria-labelledby="race-title">
          <div className={s.in}>
            <Race
              title={
                <div>
                  <div className={s.lab}>Live leaderboard</div>
                  <h2 id="race-title" className={s.h2}>
                    Winter Cup
                  </h2>
                </div>
              }
            />
            <p className={s.note}>A replay with made-up names and points.</p>
          </div>
        </section>

        <section className={s.tilt} id="who" aria-labelledby="who-title">
          <div className={s.in}>
            <div className={s.lab}>Who it’s for</div>
            <h2 id="who-title" className={s.h2}>
              Made for every side of the interview
            </h2>
            <ul className={s.cards}>
              {audiences.map((a) => (
                <li key={a.kind} className={s.tc} data-lp="tilt">
                  <Image src={a.image} alt={a.alt} sizes="(max-width: 900px) 100vw, 420px" />
                  <div className={s.glare} aria-hidden="true" />
                  <div className={s.tx}>
                    <span className={s.k} style={{ background: a.colour }}>
                      {a.kind}
                    </span>
                    <h3>{a.title}</h3>
                    <p>{a.text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className={s.note}>Photos from Unsplash.</p>
          </div>
        </section>

        <section className={s.ph} id="phone" aria-labelledby="phone-title">
          <PhoneDemo
            heading={
              <>
                <div className={s.lab}>On your phone</div>
                <h2 id="phone-title" className={s.h2}>
                  Your streak goes where you go
                </h2>
              </>
            }
          />
        </section>

        <section className={s.end} id="start" aria-labelledby="end-title">
          <div className={s.in}>
            <h2 id="end-title" data-lp="endh">
              Start
              <br />
              coding.
            </h2>
            <div className={s.row2}>
              <p>Free to start. Pick a language and get your first “Accepted” in a minute.</p>
              <Link href={start} className={s.btn} data-mag>
                {viewer ? 'Open questions' : 'Create a free account'}{' '}
                <span className={s.ar}>→</span>
              </Link>
            </div>
            <p className={s.note}>Names, scores and ratings on this page are sample data.</p>
            <footer className={s.foot}>
              <span>CodePlatform</span>
              <nav aria-label="Site">
                {footerLinks.map(([href, label]) => (
                  <Link key={href} href={href}>
                    {label}
                  </Link>
                ))}
              </nav>
            </footer>
          </div>
        </section>
      </main>

      <ModeBar />
      <LandingMotion />
    </div>
  );
}
