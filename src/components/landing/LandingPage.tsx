import { useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, BarChart3, Bell, Check, ChevronDown, CheckCircle2, CreditCard, LayoutDashboard, Menu, MoreHorizontal, Package, PawPrint, Receipt, Scissors, Search, ShieldCheck, ShoppingBag, Sparkles, Store, Users, UtensilsCrossed, Wine, X } from 'lucide-react';
import './landing.css';
import { scrollToLandingSection } from '../../lib/navigation';
import type { LandingSection } from '../../lib/navigation';

const onboardingUrl = 'https://wa.me/254725510204?text=' + encodeURIComponent('Hello, I am interested in onboarding my business to Jay POS Ltd. Please share the next steps.');
const businesses = [
  { name: 'Retail shops', icon: ShoppingBag, short: 'Retail', title: 'Your shop, at a glance', items: ['Everyday essentials', 'Household goods', 'Personal care'], amounts: ['2,450', '1,800', '950'], detail: 'Products, packs, and barcode checkout.' },
  { name: 'Butcheries', icon: UtensilsCrossed, short: 'Butchery', title: 'A fresh view of your butchery', items: ['Beef cuts · 2.5 kg', 'Chicken · 1.2 kg', 'Mince · 0.5 kg'], amounts: ['1,750', '840', '350'], detail: 'Weight-based sales and stock by the kilo.' },
  { name: 'Liquor stores', icon: Wine, short: 'Liquor store', title: 'Your store, all together', items: ['Spirits · 750 ml', 'Beer · case of 24', 'Wine · 750 ml'], amounts: ['2,400', '4,800', '1,650'], detail: 'Bottle details, cases, and stock control.' },
  { name: 'Bars & eateries', icon: Store, short: 'Bar', title: 'Every table, in the picture', items: ['Table 01 · Lunch', 'Table 04 · Drinks', 'Table 07 · Dinner'], amounts: ['2,450', '1,800', '3,950'], detail: 'Table bills, saved orders, and easy checkout.' },
  { name: 'Cosmetics', icon: Scissors, short: 'Cosmetics', title: 'A beautiful day for business', items: ['Skincare essentials', 'Hair care', 'Beauty accessories'], amounts: ['2,450', '1,800', '950'], detail: 'Shades, brands, batches, and expiry dates.' },
  { name: 'Veterinary shops', icon: PawPrint, short: 'Veterinary', title: 'More care. Less admin', items: ['Animal feed · 10 kg', 'Pet care supplies', 'Grooming essentials'], amounts: ['2,450', '1,800', '950'], detail: 'Species, batches, and expiry tracking.' },
];
const capabilities = [
  { icon: CreditCard, title: 'Goodbye, checkout chaos.', text: 'Bring cash, M-Pesa, and bank payments together. Keep customer bills and receipts close at hand.', color: 'mint', tag: 'SALES & PAYMENTS' },
  { icon: Package, title: 'Know what’s in store.', text: 'From supplier deliveries to the last item on the shelf, keep stock, batches, and low-stock alerts in view.', color: 'sky', tag: 'INVENTORY & PURCHASING' },
  { icon: BarChart3, title: 'A little more perspective.', text: 'See how your business is doing with clear sales reports, profit insights, and cashier performance.', color: 'lavender', tag: 'REPORTS & INSIGHTS' },
];

function Brand() {
  return <a href="/" className="landing-brand" aria-label="Jay POS Ltd home"><span className="landing-brand-icon"><Store size={24} strokeWidth={1.8} /></span><span>jay<span className="landing-brand-pos">pos</span><span className="landing-brand-ltd"> ltd</span></span></a>;
}

function SectionButton({ section, children, className, onNavigate }: { section: LandingSection; children: ReactNode; className?: string; onNavigate?: () => void }) {
  return <button type="button" className={className} onClick={() => {
    onNavigate?.();
    window.requestAnimationFrame(() => scrollToLandingSection(section));
  }}>{children}</button>;
}

export function LandingPage() {
  const [selectedBusiness, setSelectedBusiness] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const business = businesses[selectedBusiness];

  return (
    <div id="home" className="landing-page">
      <SectionButton section="landing-content" className="landing-skip">Skip to content</SectionButton>
      <header className="landing-nav">
        <div className="landing-container landing-nav-inner">
          <Brand />
          <nav aria-label="Main navigation" className="landing-nav-links"><SectionButton section="features">The platform <ChevronDown size={13} /></SectionButton><SectionButton section="businesses">Built for your business</SectionButton><SectionButton section="team">Why Jay POS?</SectionButton></nav>
          <div className="landing-nav-actions"><a href="/login" className="landing-signin">Sign in <ArrowUpRight size={15} /></a><a href={onboardingUrl} target="_blank" rel="noreferrer" className="landing-button landing-button-outline landing-contact">Contact sales</a><SectionButton section="get-started" className="landing-button landing-button-primary landing-nav-start">Get your business onboarded <ArrowRight size={16} /></SectionButton><button type="button" className="landing-menu-toggle" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} aria-controls="landing-mobile-nav" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={22} /> : <Menu size={22} />}</button></div>
        </div>
        {menuOpen && <nav id="landing-mobile-nav" className="landing-mobile-nav" aria-label="Mobile navigation"><SectionButton section="features" onNavigate={() => setMenuOpen(false)}>The platform</SectionButton><SectionButton section="businesses" onNavigate={() => setMenuOpen(false)}>Built for your business</SectionButton><SectionButton section="team" onNavigate={() => setMenuOpen(false)}>Why Jay POS?</SectionButton><a href={onboardingUrl} target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}>Contact sales <ArrowUpRight size={16} /></a></nav>}
      </header>

      <main id="landing-content">
        <section className="landing-hero landing-container" aria-labelledby="landing-title">
          <p className="landing-eyebrow landing-hero-eyebrow"><span className="landing-new-badge">A brighter way to POS</span> Built for everyday business <Sparkles size={14} /></p>
          <h1 id="landing-title">Big possibilities.<br /><span>One happy workspace.</span></h1>
          <p className="landing-intro">Your sales, stock, and people. Finally together.<br className="landing-desktop-break" /> Meet the point of sale that makes room for your next big thing.</p>
          <a className="landing-button landing-button-primary landing-hero-button" href={onboardingUrl} target="_blank" rel="noreferrer">Get your business onboarded <ArrowRight size={18} /></a>
          <p className="landing-hero-note"><Check size={14} /> Personal setup support <span>·</span> Built around your business</p>

          <div id="businesses" className="landing-business-picker">
            <p>What does your everyday look like?</p>
            <div className="landing-business-options" role="group" aria-label="Choose a business preview">{businesses.map(({ name, icon: Icon }, index) => <button key={name} type="button" className={'landing-business-option' + (selectedBusiness === index ? ' is-selected' : '')} aria-pressed={selectedBusiness === index} onClick={() => setSelectedBusiness(index)}><span className="landing-option-check">{selectedBusiness === index && <Check size={10} strokeWidth={3} />}</span><Icon size={23} strokeWidth={1.5} /><span>{name}</span></button>)}</div>
          </div>
        </section>

        <section className="landing-product-section" aria-label="Interactive illustrative product preview">
          <div className="landing-product-wash" aria-hidden="true" />
          <div className="landing-dashboard landing-container">
            <aside className="landing-dashboard-sidebar" aria-hidden="true">
              <div className="landing-workspace-logo"><Store size={18} /><span>My workspace<small>{business.short} business</small></span><ChevronDown size={13} /></div>
              <div className="landing-sidebar-search"><Search size={14} /> Search anything <span>⌘ K</span></div>
              <div className="landing-sidebar-label">WORKSPACE</div>
              <div className="landing-sidebar-item is-active"><LayoutDashboard size={16} /> Overview</div><div className="landing-sidebar-item"><CreditCard size={16} /> Point of sale</div><div className="landing-sidebar-item"><Package size={16} /> Inventory <span>128</span></div><div className="landing-sidebar-item"><Users size={16} /> Customers</div><div className="landing-sidebar-item"><BarChart3 size={16} /> Reports</div>
              <div className="landing-sidebar-bottom"><span className="landing-avatar">JK</span><span>Jane Kamau<small>Business owner</small></span><MoreHorizontal size={16} /></div>
            </aside>
            <div className="landing-dashboard-content">
              <div className="landing-dashboard-bar"><span><span className="landing-breadcrumb">Workspace</span> / Overview</span><span><span className="landing-demo-badge">EXAMPLE DATA</span><Bell size={16} /><span className="landing-avatar">JK</span></span></div>
              <div className="landing-dashboard-body">
                <div className="landing-dashboard-heading"><div><p>A little clarity. A lot of possibility.</p><h2 aria-live="polite">{business.title}<span className="landing-heading-dot">.</span></h2></div><span className="landing-today">Today <ChevronDown size={13} /></span></div>
                <div className="landing-metrics"><div className="landing-metric landing-metric-lavender"><span>Today’s sales <CreditCard size={16} /></span><strong><small>KSh</small> 48,250</strong><p><span><ArrowUpRight size={12} /> 12.8%</span> vs. yesterday</p></div><div className="landing-metric landing-metric-mint"><span>Transactions <Receipt size={16} /></span><strong>64</strong><p>Little moments. Big progress.</p></div><div className="landing-metric landing-metric-peach"><span>Items in stock <Package size={16} /></span><strong>1,284</strong><p>Everything in its place.</p></div></div>
                <div className="landing-dashboard-panels">
                  <div className="landing-sales-panel"><div className="landing-panel-heading"><h3>Sales overview</h3><span>This week <ChevronDown size={12} /></span></div><div className="landing-chart-layout"><div className="landing-chart-axis"><span>50k</span><span>25k</span><span>0</span></div><div className="landing-chart" role="img" aria-label="Illustrative weekly sales: Monday 24,000, Tuesday 32,500, Wednesday 28,500, Thursday 41,000, Friday 35,500, Saturday 48,250, Sunday 37,500 Kenyan shillings">{[48, 65, 57, 82, 71, 96.5, 75].map((height, index) => <div className={'landing-chart-column' + (index === 5 ? ' is-highlighted' : '')} key={index}><div className="landing-chart-track"><span style={{ height: height + '%' }} /></div><span>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index]}</span></div>)}</div></div></div>
                  <div className="landing-payments-panel"><div className="landing-panel-heading"><h3>Payments, together</h3><MoreHorizontal size={17} /></div><div className="landing-payment-method"><span className="landing-payment-icon"><CreditCard size={16} /></span><span>M-Pesa<small>Mobile payments</small></span><strong>KSh 28,500</strong></div><div className="landing-payment-method"><span className="landing-payment-icon"><Receipt size={16} /></span><span>Cash<small>Over the counter</small></span><strong>KSh 15,250</strong></div><div className="landing-payment-method"><span className="landing-payment-icon"><Store size={16} /></span><span>Bank<small>Bank payments</small></span><strong>KSh 4,500</strong></div><div className="landing-payment-summary"><CheckCircle2 size={13} /> One clear picture of your day.</div></div>
                </div>
                <div className="landing-recent-sales"><div className="landing-panel-heading"><h3>Recent sales</h3><span>{business.detail}</span></div><div className="landing-sales-table" role="table" aria-label={'Example ' + business.name.toLowerCase() + ' sales'}><div className="landing-sale-row landing-sale-header" role="row"><span role="columnheader">Item / order</span><span role="columnheader">Team member</span><span role="columnheader">Status</span><span role="columnheader">Amount</span></div>{business.items.map((item, index) => <div className="landing-sale-row" role="row" key={item}><span role="cell"><span className={'landing-item-dot landing-item-dot-' + index} />{item}</span><span role="cell"><span className="landing-mini-avatar">{['JK', 'AM', 'JK'][index]}</span>{['Jane K.', 'Alex M.', 'Jane K.'][index]}</span><span role="cell"><span className="landing-status"><Check size={10} /> Completed</span></span><span role="cell">KSh {business.amounts[index]}</span></div>)}</div></div>
              </div>
            </div>
          </div>
          <div className="landing-floating-note"><span><Check size={18} /></span><div><strong>Less juggling. More doing.</strong><p>That’s a good day in business.</p></div><Sparkles size={20} /></div>
          <p className="landing-preview-caption">A peek at the possibilities. Illustrative preview with example data.</p>
        </section>

        <section className="landing-business-strip landing-container" aria-label="Platform benefits"><p>Made for the people behind the counter.<br /><strong>And everything they’re building.</strong></p><div><span><ShieldCheck size={20} /> Role-based access</span><span><Users size={20} /> Your team, connected</span><span><Store size={20} /> Six business types</span><span><Receipt size={20} /> Built for KSh</span></div></section>

        <section id="features" className="landing-features landing-container" aria-labelledby="features-title">
          <div className="landing-section-heading"><p className="landing-eyebrow">A LITTLE LESS BUSYWORK</p><h2 id="features-title">Everything clicks.<br />Your business moves forward.</h2><p>A thoughtful home for all the moving parts.<br />So you can spend more time on the part you love.</p></div>
          <div className="landing-feature-grid">{capabilities.map(({ icon: Icon, title, text, color, tag }) => <article className={'landing-feature landing-feature-' + color} key={title}><div className="landing-feature-top"><Icon size={30} strokeWidth={1.4} /><span>{tag}</span></div><h3>{title}</h3><p>{text}</p><a href={onboardingUrl} target="_blank" rel="noreferrer">Let’s talk <ArrowUpRight size={17} /><span className="landing-sr-only"> about {tag.toLowerCase()}</span></a></article>)}</div>
        </section>

        <section id="team" className="landing-team-section" aria-labelledby="team-title"><div className="landing-team-copy"><p className="landing-eyebrow"><Users size={16} /> GOOD BUSINESS IS A TEAM EFFORT</p><h2 id="team-title">Different roles.<br />All on the same page.</h2><p>Bring your people into one shared workspace. Give admins, managers, and cashiers the access they need, with individual accounts and accountable shifts.</p><ul><li><Check size={16} /> Clear roles and permissions</li><li><Check size={16} /> Cashier shifts you can keep track of</li><li><Check size={16} /> Sales and stock, working together</li></ul><a href={onboardingUrl} target="_blank" rel="noreferrer" className="landing-button landing-button-outline">Find your flow <ArrowRight size={17} /></a></div><div className="landing-team-visual"><div className="landing-team-board"><div className="landing-team-board-heading"><span><Users size={20} /> The everyday dream team</span><span className="landing-avatar-stack"><span>JK</span><span>AM</span><span>SN</span></span></div><p>One workspace. Everyone in the loop.</p><div className="landing-team-row landing-team-row-header"><span>Team member</span><span>Role</span><span>Workspace</span></div>{[{ initials: 'JK', name: 'Jane Kamau', role: 'Admin' }, { initials: 'AM', name: 'Alex Mwangi', role: 'Manager' }, { initials: 'SN', name: 'Sam Njeri', role: 'Cashier' }].map(({ initials, name, role }) => <div key={initials} className="landing-team-row"><span><span className="landing-mini-avatar">{initials}</span>{name}</span><span className={'landing-role landing-role-' + role.toLowerCase()}>{role}</span><span><CheckCircle2 size={13} /> Connected</span></div>)}<div className="landing-team-board-footer"><ShieldCheck size={15} /> The right access. For the right people.<span>EXAMPLE</span></div></div><div className="landing-team-note"><Sparkles size={23} /><span>More together.<br /><strong>More possible.</strong></span></div></div></section>

        <section id="get-started" className="landing-cta landing-container" aria-labelledby="cta-title"><p className="landing-eyebrow">HERE’S TO YOUR NEXT CHAPTER</p><h2 id="cta-title">Good things are in store.</h2><p>Tell us about your business. We’ll help you get set up.</p><a href={onboardingUrl} target="_blank" rel="noreferrer" className="landing-button landing-button-primary">Let’s make it happen <ArrowRight size={18} /></a><span className="landing-cta-signin">Already part of the team? <a href="/login">Sign in <ArrowUpRight size={13} /></a></span></section>
      </main>
      <footer className="landing-footer landing-container"><Brand /><p>A brighter everyday for your business.</p><span>© {new Date().getFullYear()} Jay POS Ltd</span><a href={onboardingUrl} target="_blank" rel="noreferrer">Let’s talk <ArrowUpRight size={14} /></a></footer>
    </div>
  );
}
