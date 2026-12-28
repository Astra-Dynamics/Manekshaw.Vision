import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Plus, Search } from 'lucide-react';
import { ThemeMode } from '../types';
import {
  FAQ_CATEGORIES,
  FaqCategory,
  GITHUB_REPO_URL,
  V2_FAQ_DATA,
} from '../data/editorialContent';
import { EditorialShell } from '../components/editorial/EditorialChrome';

export interface FaqPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onNavigateDashboard: () => void;
  onNavigateTheatre: () => void;
  onNavigateLogin: (mode?: 'signin' | 'signup') => void;
}

export const FaqPage: React.FC<FaqPageProps> = ({
  theme,
  onToggleTheme,
  onNavigate,
  onNavigateDashboard,
  onNavigateTheatre,
  onNavigateLogin,
}) => {
  const [activeCategory, setActiveCategory] = useState<FaqCategory>('All');
  const [query, setQuery] = useState('');
  const [openQuestion, setOpenQuestion] = useState<string | null>(V2_FAQ_DATA[0].question);
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = 'FAQs — Manekshaw.Vision v2.0';

    const scriptId = 'mv-faq-jsonld';
    const existing = document.getElementById(scriptId);
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: V2_FAQ_DATA.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    });
    document.head.appendChild(script);
    return () => {
      document.getElementById(scriptId)?.remove();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return V2_FAQ_DATA.filter((item) => {
      const catOk = activeCategory === 'All' || item.category === activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, query]);

  const handleAccordionKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (idx + 1) % filtered.length;
      triggerRefs.current[next]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (idx - 1 + filtered.length) % filtered.length;
      triggerRefs.current[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      triggerRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      triggerRefs.current[filtered.length - 1]?.focus();
    }
  };

  return (
    <EditorialShell
      activeRoute="/faq"
      theme={theme}
      onToggleTheme={onToggleTheme}
      onNavigate={onNavigate}
      onNavigateDashboard={onNavigateDashboard}
      onNavigateTheatre={onNavigateTheatre}
      onNavigateLogin={onNavigateLogin}
    >
      <section className="mv-ed-page-hero">
        <div className="mv-ed-container">
          <p className="mv-ed-eyebrow">
            <span className="mv-ed-eyebrow-num">FAQs //</span>
            <span>Documentation &amp; Answers</span>
          </p>
          <h1 className="mv-ed-display" style={{ maxWidth: '17ch' }}>
            Understanding the platform.
          </h1>
          <p className="mv-ed-lede" style={{ marginTop: 22 }}>
            How the Dashboard, Forums, and Pragya fit together — plus source curation,
            SOI-aligned cartography, privacy boundaries, and open-source transparency.
          </p>
        </div>
      </section>

      <section className="mv-ed-page-section" style={{ paddingTop: 40 }}>
        <div className="mv-ed-container">
          {/* Controls: minimal search + hairline category tabs */}
          <div className="mv-ed-faq-controls">
            <div className="mv-ed-search-wrap">
              <Search
                size={15}
                strokeWidth={1.75}
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 16,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--ed-ink-3)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="search"
                className="mv-ed-search-input"
                placeholder="Search questions (e.g. SOI, Pragya, SimHash)..."
                aria-label="Search frequently asked questions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            <div className="mv-ed-tabs" role="tablist" aria-label="FAQ categories">
              {FAQ_CATEGORIES.map((cat) => {
                const isActive = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`mv-ed-tab${isActive ? ' is-active' : ''}`}
                    onClick={() => setActiveCategory(cat)}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accordion list */}
          {filtered.length === 0 ? (
            <div style={{ padding: '48px 0', color: 'var(--ed-ink-2)' }}>
              <p style={{ fontSize: 16 }}>No questions matched “{query}”.</p>
              <button
                type="button"
                className="mv-ed-inline-link"
                style={{ marginTop: 12 }}
                onClick={() => {
                  setQuery('');
                  setActiveCategory('All');
                }}
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div style={{ maxWidth: 920 }}>
              {filtered.map((item, idx) => {
                const isOpen = openQuestion === item.question;
                const panelId = `faq-panel-${idx}`;
                const btnId = `faq-trigger-${idx}`;
                return (
                  <div className="mv-ed-faq-item" key={item.question}>
                    <h2 style={{ margin: 0, fontSize: 'inherit' }}>
                      <button
                        ref={(el) => {
                          triggerRefs.current[idx] = el;
                        }}
                        id={btnId}
                        type="button"
                        className="mv-ed-faq-q"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onKeyDown={(e) => handleAccordionKeyDown(e, idx)}
                        onClick={() => setOpenQuestion(isOpen ? null : item.question)}
                      >
                        <span>{item.question}</span>
                        <Plus
                          size={18}
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className={`mv-ed-faq-icon${isOpen ? ' is-open' : ''}`}
                        />
                      </button>
                    </h2>

                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={btnId}
                      className={`mv-ed-faq-panel${isOpen ? ' is-open' : ''}`}
                    >
                      <div className="mv-ed-faq-panel-inner">
                        <p
                          style={{
                            fontFamily: 'var(--ed-mono)',
                            fontSize: 11,
                            letterSpacing: '0.1em',
                            textTransform: 'uppercase',
                            color: 'var(--ed-accent-text)',
                            marginBottom: 8,
                          }}
                        >
                          {item.category}
                        </p>
                        <p className="mv-ed-faq-a">{item.answer}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Support / Next Step */}
          <div style={{ marginTop: 64, paddingTop: 32, borderTop: '1px solid var(--ed-rule-strong)', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 20 }}>
            <div>
              <h2 className="mv-ed-h3">Still have a question or spotted a feed issue?</h2>
              <p style={{ marginTop: 6, fontSize: 14.5, color: 'var(--ed-ink-2)' }}>
                Check live pipeline diagnostics at /status or open an issue directly on GitHub.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              <a
                href="/status"
                className="mv-ed-btn-quiet"
                onClick={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    onNavigate('/status');
                  }
                }}
              >
                <span>Data Status</span>
                <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </a>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mv-ed-btn-primary"
              >
                <span>Open GitHub Issues</span>
                <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </EditorialShell>
  );
};
