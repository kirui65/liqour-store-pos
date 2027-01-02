import { ArrowDown, ArrowRight, ArrowUpRight, BarChart3, Check, ChevronRight, CreditCard, Layers3, Package, ShieldCheck, Sparkles, Store, Users } from 'lucide-react';
import './landing.css';

const onboardingUrl = `https://wa.me/254725510204?text=${encodeURIComponent('Hello, I am interested in onboarding my business to Jay POS Ltd. Please share the next steps.')}`;
const capabilities = [
  { icon: CreditCard, title: 'A smoother checkout.', text: 'Cash, M-Pesa, and bank payments. Customer bills, receipts, and private table tabs, all in one place.' },
  { icon: Package, title: 'Every item, accounted for.', text: 'Stay on top of stock, supplier deliveries, batches, and low-stock alerts without the guesswork.' },
  { icon: BarChart3, title: 'See the bigger picture.', text: 'Turn everyday sales into useful insights with profit reports, cashier performance, and stock movement.' },
  { icon: Users, title: 'Your team. In sync.', text: 'Give managers, admins, and cashiers the right access, with individual accounts and accountable shifts.' },
];

export function LandingPage() {
  return (
    <div id="home" className="landing-page">
      <a href="#landing-content" className="landing-skip">Skip to content</a>
      <header className="landing-nav landing-container">
        <a href="#home" className="landing-brand" aria-label="Jay POS Ltd home"><span className="landing-brand-icon"><Store size={22} /></span><span>JAY POS<span className="landing-brand-ltd"> LTD</span></span></a>
        <nav aria-label="Main navigation" className="landing-nav-links"><a href="#features">The platform</a><a href="#businesses">Built for you</a><a href="#get-started">Get started</a></nav>
        <a href="#login" className="landing-signin">Sign in <ArrowUpRight size={16} /></a>
      </header>

      <main id="landing-content">
        <section className="landing-hero landing-container" aria-labelledby="landing-title">
          <div className="landing-hero-copy">
            <p className="landing-eyebrow"><span /> A little more control. A lot more possibility.</p>
            <h1 id="landing-title">Good business.<br />Beautifully<br /><em>in your hands.</em></h1>
            <p className="landing-intro">From the first sale to the last count. Meet the point of sale that brings your sales, stock, and people together — so you can focus on what comes next.</p>
            <div className="landing-actions"><a className="landing-button landing-button-gold" href={onboardingUrl} target="_blank" rel="noreferrer">Let’s talk business <ArrowUpRight size={18} /></a><a className="landing-text-link" href="#features">Explore the platform <ArrowRight size={17} /></a></div>
            <div className="landing-hero-notes"><span><ShieldCheck size={16} /> Role-based access</span><span><Layers3 size={16} /> Multiple business types</span></div>
          </div>

          <div className="landing-showcase" aria-label="Illustrative point-of-sale dashboard, not live business data">
            <div className="landing-orbit" aria-hidden="true" />
            <div className="landing-preview">
              <div className="landing-preview-top"><span><Store size={17} /> The everyday, elevated.</span><span className="landing-preview-dot" /></div>
              <div className="landing-preview-body">
                <div className="landing-preview-heading"><div><p>YOUR BUSINESS AT A GLANCE</p><h2>A clearer kind of day.</h2></div><span className="landing-preview-icon"><BarChart3 size={20} /></span></div>
                <div className="landing-preview-total"><span>Today’s sales</span><strong><small>KSh</small> 48,250<span>.00</span></strong><span className="landing-preview-caption">Every sale. One clear picture.</span></div>
                <div className="landing-chart" role="img" aria-label="Illustrative sales bar chart">{[34, 49, 39, 65, 54, 76, 62, 89, 71, 96, 83, 100].map((height, index) => <span key={index} style={{ height: `${height}%` }} />)}</div>
                <div className="landing-chart-labels"><span>OPENING</span><span>THE DAY, IN PERSPECTIVE</span><span>NOW</span></div>
                <div className="landing-preview-stats"><div><span>Sales & payments</span><strong>Working together <Check size={14} /></strong></div><div><span>Inventory & team</span><strong>All connected <Check size={14} /></strong></div></div>
              </div>
              <div className="landing-preview-footer"><span><ShieldCheck size={13} /> Designed for your everyday</span><span>ILLUSTRATIVE PREVIEW</span></div>
            </div>
            <div className="landing-floating-note"><span><Check size={19} /></span><div><strong>Less juggling. More doing.</strong><p>One workspace for your business.</p></div></div>
            <p className="landing-showcase-caption">YOUR NEXT CHAPTER STARTS WITH A CLEARER VIEW.</p>
          </div>
          <a href="#features" className="landing-scroll"><ArrowDown size={15} /> MADE FOR THE WAY YOU WORK</a>
        </section>

        <section id="businesses" className="landing-business-strip" aria-label="Supported business types"><div className="landing-container"><p>Different businesses. One thoughtful platform.</p><div>{['Retail shops', 'Butcheries', 'Liquor stores & bars', 'Cosmetics', 'Veterinary shops'].map(name => <span key={name}>{name}</span>)}</div></div></section>

        <section id="features" className="landing-features landing-container" aria-labelledby="features-title">
          <div className="landing-section-heading"><p className="landing-eyebrow">THE DETAILS MAKE THE DIFFERENCE</p><h2 id="features-title">Everything you need.<br /><em>Nothing in your way.</em></h2><p>A considered workspace for the busy counter, the growing team, and the person behind it all.</p></div>
          <div className="landing-feature-grid">{capabilities.map(({ icon: Icon, title, text }, index) => <article className="landing-feature" key={title}><div className="landing-feature-top"><Icon size={25} strokeWidth={1.4} /><span>0{index + 1}</span></div><h3>{title}</h3><p>{text}</p></article>)}</div>
        </section>

        <section id="get-started" className="landing-cta landing-container" aria-labelledby="cta-title"><div className="landing-cta-inner"><div><p className="landing-eyebrow"><Sparkles size={15} /> YOUR BUSINESS DESERVES THIS</p><h2 id="cta-title">Make room for<br /><em>your next big thing.</em></h2><p>Tell us about your business. We’ll help you get set up.</p></div><div className="landing-cta-actions"><a href={onboardingUrl} target="_blank" rel="noreferrer" className="landing-button landing-button-gold">Start the conversation <ArrowUpRight size={18} /></a><a href="#login" className="landing-text-link">Already with us? Sign in <ChevronRight size={16} /></a></div></div></section>
      </main>
      <footer className="landing-footer landing-container"><a href="#home" className="landing-brand"><Store size={19} /> JAY POS LTD</a><p>Thoughtfully built for everyday business.</p><span>© {new Date().getFullYear()} Jay POS Ltd</span></footer>
    </div>
  );
}
