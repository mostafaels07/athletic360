import { Component, type ReactNode } from 'react';

/** If a screen fails to draw, say so and offer a way on, instead of leaving an empty page. */
export class ErrorBoundary extends Component<{ children: ReactNode; tr?: (en: string, ar: string) => string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    const tr = this.props.tr ?? ((en: string, ar: string) => (document.documentElement.lang === 'ar' ? ar : en));
    return (
      <div className="col" role="alert" data-screen-error>
        <div className="empty">{tr('This page could not be shown. Your data is safe.', 'الصفحة دي ماقدرتش تفتح. بياناتك في أمان.')}</div>
        <div className="row wrap">
          <button className="btn pri" onClick={() => location.reload()}>{tr('Try again', 'جرب تاني')}</button>
          <a className="btn" href="#/">{tr('Go home', 'الرئيسية')}</a>
        </div>
      </div>
    );
  }
}
