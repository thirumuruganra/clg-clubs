import React from 'react';
import wavcIcon from '../assets/WAVC-edit.png';
import { CampusPhoto } from '../components/ui/campus-photo';
import { Reveal } from '../components/ui/reveal';

const LandingPage = () => {
  const navItems = [
    { label: 'How it works', href: '#how-it-works' },
  ];

  const handleSectionNav = (event, href) => {
    if (!href.startsWith('#')) return;

    event.preventDefault();
    const target = document.querySelector(href);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="ambient-light relative flex min-h-dvh w-full flex-col overflow-x-clip font-body text-text-primary">
      <div className="pointer-events-none absolute inset-0 -z-10">
        <div className="atmosphere-grid"></div>
      </div>

      <header className="glass-chrome sticky top-0 z-50 flex items-center justify-between border-b px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 text-text-primary sm:gap-4">
          <div className="size-10 overflow-hidden rounded-xl bg-primary/18 p-2 shadow-soft-sm">
            <img src={wavcIcon} alt="WAVC Logo" className="h-full w-full object-contain" />
          </div>
          <span className="font-display text-2xl font-bold">WAVC</span>
        </div>

        <div className="flex items-center gap-2 md:flex-1 md:justify-end md:gap-8">
          <nav className="hidden items-center gap-8 md:flex">
            {navItems.map((item) => (
              <a
                key={item.label}
                className="interactive-press rounded-lg px-2 py-1 text-sm font-semibold text-text-primary transition-colors hover:text-primary"
                href={item.href}
                onClick={(event) => handleSectionNav(event, item.href)}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <button
            onClick={() => window.location.href = '/login'}
            className="interactive-press flex h-10 min-w-20 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-primary px-4 text-sm font-bold text-white shadow-soft-md hover:shadow-soft-lg"
          >
            <span className="truncate">Login</span>
          </button>
        </div>
      </header>

      <main className="relative z-10 grow flex flex-col">
        <section className="relative -mt-[73px] flex min-h-[min(100svh,52rem)] flex-col justify-end px-4 pb-12 pt-[73px] sm:px-6 md:pb-24 lg:px-8">
          <CampusPhoto alt="Tree-lined campus road" />
          <div className="layout-content-container relative mx-auto w-full max-w-240 pt-8">
            <Reveal className="max-w-160" distance={20}>
              <span className="kicker-label border-white/28 bg-black/40 text-white">SSN Campus Network</span>
              <h1 className="headline-display mt-4 text-white">
                Stay in the loop. Run your campus story.
              </h1>
              <p className="type-lead mt-2 text-white/88 sm:mt-4">
                Discover events, join communities, and manage club momentum from one home built for student life.
              </p>
              <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:gap-4">
                <button
                  onClick={() => window.location.href = '/login'}
                  className="interactive-press inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-6 text-base font-bold text-slate-900 hover:bg-slate-100 sm:w-auto"
                >
                    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                  <span>Sign in with Google</span>
                </button>
                <button
                  onClick={() => window.location.href = '/student/clubs'}
                  className="interactive-press inline-flex h-12 w-full items-center justify-center rounded-xl border border-white/35 bg-white/10 px-6 text-base font-bold text-white transition-colors hover:bg-white/18 sm:w-auto"
                >
                  Explore Clubs
                </button>
              </div>
            </Reveal>

            {/* One strip, one blur. No blur from md up: the header and the three cards are already four. */}
            <div className="glass-tile enter-rise enter-delay-1 mt-4 grid grid-cols-3 divide-x divide-white/12 rounded-2xl text-white sm:mt-8 md:backdrop-filter-none">
              {[
                { label: 'Events This Month', value: '10+' },
                { label: 'Active Clubs', value: '25+' },
                { label: 'Students Connected', value: '3000+' },
              ].map((stat) => (
                <div key={stat.label} className="p-2 sm:p-4">
                  <p className="type-metric text-white">{stat.value}</p>
                  <p className="type-label mt-1 text-white/76">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="relative -mt-8 px-4 sm:px-6 md:-mt-16 lg:px-8">
          {/* No Reveal here: its will-change would stop the glass from seeing the hero. */}
          <div className="layout-content-container mx-auto grid max-w-240 grid-cols-1 gap-4 md:grid-cols-3">
            {[
              { title: 'Centralized Events', body: 'Find upcoming activities from all clubs in one place.' },
              { title: 'Personalized Feed', body: 'Get recommendations based on your interests and follows.' },
              { title: 'Club Workflows', body: 'Publish events, track RSVPs, and manage attendance.' },
            ].map((item, index) => (
              <article
                key={item.title}
                // Stacked on phones, only the first card overlaps the photo.
                className={`feature-card glass-overlay p-4 sm:p-6${index ? ' max-md:backdrop-filter-none' : ''}`}
              >
                <h2 className="text-xl font-bold text-text-primary dark:text-white">{item.title}</h2>
                <p className="type-body mt-2 text-text-secondary dark:text-text-dark-secondary">{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="about" className="mt-8 px-4 pb-8 sm:px-6 lg:mt-12 lg:px-8 lg:pb-12">
          <Reveal className="layout-content-container mx-auto grid max-w-240 items-stretch gap-6 rounded-3xl border border-border-subtle bg-surface-panel p-6 shadow-soft-sm sm:p-8 lg:grid-cols-[1.1fr_1fr]" delay={80}>
            <div className="flex h-full flex-col justify-center gap-4 lg:pr-4">
              <span className="kicker-label w-fit">Built for campus communities</span>
              <h2 className="section-title text-text-primary dark:text-white">Every club moment in one shared flow.</h2>
              <p className="type-body mt-2 text-text-secondary dark:text-text-dark-secondary">
                WAVC lets students discover what matters now and gives club admins a faster way to organize events, followers, and attendance.
              </p>
            </div>
            <div id="how-it-works" className="grid grid-cols-1 content-start gap-2 scroll-mt-24 sm:grid-cols-3 sm:gap-4 lg:grid-cols-1">
              {[
                { title: 'Discover', body: 'Browse curated events from followed and new clubs.' },
                { title: 'Register', body: 'RSVP quickly and keep your activity history organized.' },
                { title: 'Participate', body: 'Attend events and grow your campus involvement.' },
              ].map((step) => (
                <div key={step.title} className="interactive-press h-full rounded-xl border border-border-subtle bg-surface-muted p-4 dark:border-border-strong dark:bg-surface-canvas">
                  <h3 className="text-base font-semibold text-text-primary dark:text-white">{step.title}</h3>
                  <p className="mt-1 text-sm text-text-secondary dark:text-text-dark-secondary">{step.body}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </section>
      </main>

      <footer id="contact" className="relative z-10 px-4 py-8 text-center text-text-primary">
        <div className="layout-content-container relative z-10 mx-auto flex w-full max-w-240 flex-col items-center gap-6">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 overflow-hidden rounded-full bg-primary/12 p-2 shadow-soft-sm">
              <img src={wavcIcon} alt="WAVC Logo" className="h-full w-full object-contain" />
            </div>
            <span className="font-display text-3xl font-bold leading-none text-text-primary dark:text-white">WAVC</span>
          </div>

          <div className="flex flex-col items-center gap-4">
            <span className="kicker-label px-4 py-2 text-xs">
              The Team that made this possible
            </span>
            <div className="flex flex-wrap items-center justify-center gap-x-0 gap-y-2 text-base font-semibold text-text-secondary dark:text-text-dark-secondary">
              <a
                className="interactive-press px-4 transition-colors hover:text-primary"
                href="https://www.linkedin.com/in/thirumuruganra/"
                target="_blank"
                rel="noreferrer"
              >
                Thirumurugan RA
              </a>
              <span className="hidden h-5 w-px bg-border-subtle dark:bg-border-strong sm:block" aria-hidden="true"></span>
              <a
                className="interactive-press px-4 transition-colors hover:text-primary"
                href="https://www.linkedin.com/in/vishalmuralidharan/"
                target="_blank"
                rel="noreferrer"
              >
                Vishal Muralidharan
              </a>
            </div>
          </div>

          <div className="mb-1 flex flex-wrap justify-center gap-4">
            <a
              className="interactive-press flex h-12 w-12 items-center justify-center rounded-full border border-border-subtle bg-surface-muted text-text-secondary shadow-soft-sm transition-colors hover:border-primary/40 hover:text-primary dark:border-border-strong dark:bg-surface-elevated dark:text-text-dark-secondary dark:hover:text-white"
              href="https://github.com/thirumuruganra/clg-clubs"
              target="_blank"
              rel="noreferrer"
              aria-label="Open clg-clubs GitHub repository"
              title="GitHub"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden="true">
                <path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.44 9.8 8.2 11.38.6.1.82-.26.82-.58v-2.24c-3.34.73-4.04-1.42-4.04-1.42-.55-1.4-1.33-1.77-1.33-1.77-1.08-.74.08-.72.08-.72 1.2.08 1.83 1.23 1.83 1.23 1.06 1.82 2.79 1.3 3.47.99.1-.77.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.9 0-1.3.47-2.36 1.23-3.2-.12-.3-.53-1.52.12-3.17 0 0 1-.32 3.3 1.22a11.43 11.43 0 0 1 6 0c2.3-1.54 3.3-1.22 3.3-1.22.65 1.65.24 2.87.12 3.17.77.84 1.23 1.9 1.23 3.2 0 4.58-2.8 5.6-5.48 5.9.43.38.82 1.1.82 2.22v3.3c0 .32.22.69.83.58A12 12 0 0 0 24 12c0-6.63-5.37-12-12-12Z" />
              </svg>
            </a>
            <a
              className="interactive-press flex h-12 w-12 items-center justify-center rounded-full border border-border-subtle bg-surface-muted text-text-secondary shadow-soft-sm transition-colors hover:border-primary/40 hover:text-primary dark:border-border-strong dark:bg-surface-elevated dark:text-text-dark-secondary dark:hover:text-white"
              href="mailto:wavc.contact@gmail.com"
              aria-label="Email wavc.contact@gmail.com"
              title="wavc.contact@gmail.com"
            >
              <span className="material-symbols-outlined">mail</span>
            </a>
          </div>

          <p className="w-full text-center text-sm font-medium text-text-tertiary dark:text-text-dark-secondary/80">© 2026 WAVC. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
