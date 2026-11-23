import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  HeartPulse,
  House,
  IdCard,
  Landmark,
  LockKeyhole,
  Mail,
  Menu,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import "./App.css";

const services = [
  {
    title: "Benefits and support",
    description: "Find financial help, family support, and benefits you may be eligible for.",
    icon: HeartPulse,
    tasks: ["Explore available support", "Check eligibility", "Manage a claim"],
  },
  {
    title: "Taxes and payments",
    description: "Manage tax details, make a payment, or find help with a bill.",
    icon: CreditCard,
    tasks: ["Make a payment", "Review a bill", "Find tax guidance"],
  },
  {
    title: "Identity and documents",
    description: "Apply for, renew, or update your personal documents.",
    icon: IdCard,
    tasks: ["Renew a document", "Update personal details", "Check an application"],
  },
  {
    title: "Housing and local services",
    description: "Get help with housing, your neighborhood, and local services.",
    icon: House,
    tasks: ["Find housing support", "Contact local services", "Report a local issue"],
  },
  {
    title: "Health and care",
    description: "Find health resources, care services, and help for your family.",
    icon: HeartPulse,
    tasks: ["Find care services", "Explore health resources", "Get family support"],
  },
  {
    title: "Work and retirement",
    description: "Explore employment resources, workplace information, and retirement support.",
    icon: BriefcaseBusiness,
    tasks: ["Find work resources", "Explore retirement support", "Get workplace guidance"],
  },
];

const popularTasks = [
  { title: "Track an application", icon: FileText, service: services[2] },
  { title: "Make a payment", icon: CreditCard, service: services[1] },
  { title: "Book an appointment", icon: CalendarDays, service: services[4] },
];

function App() {
  const [query, setQuery] = useState("");
  const [activeDialog, setActiveDialog] = useState(null);
  const [accountMode, setAccountMode] = useState("signin");
  const [formMessage, setFormMessage] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const searchRef = useRef(null);
  const dialogRef = useRef(null);

  const filteredServices = services.filter((service) => {
    const text = `${service.title} ${service.description} ${service.tasks.join(" ")}`;
    return text.toLowerCase().includes(query.trim().toLowerCase());
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (activeDialog && !dialog.open) dialog.showModal();
    if (!activeDialog && dialog.open) dialog.close();
  }, [activeDialog]);

  function openAccount(mode = "signin") {
    setAccountMode(mode);
    setFormMessage("");
    setActiveDialog({ type: "account" });
  }

  function openService(service) {
    setFormMessage("");
    setActiveDialog({ type: "service", service });
  }

  function handleSearch(event) {
    event.preventDefault();
    setHasSearched(true);
    document.getElementById("services")?.scrollIntoView({ behavior: "smooth" });
  }

  function handleAccountSubmit(event) {
    event.preventDefault();
    setFormMessage("Account access is not connected in this demo. Connect an identity provider to enable secure sign-in.");
  }

  function closeDialog() {
    if (dialogRef.current?.open) dialogRef.current.close();
    setActiveDialog(null);
  }

  return (
    <div className="site-shell">
      <div className="utility-bar">
        <div className="utility-inner">
          <span><ShieldCheck size={15} aria-hidden="true" /> Official public service portal</span>
          <a href="#help">Help and contact <ExternalLink size={13} aria-hidden="true" /></a>
        </div>
      </div>

      <header className="site-header">
        <a className="brand" href="#top" aria-label="Civic Services home">
          <span className="brand-mark"><Landmark size={23} strokeWidth={1.8} aria-hidden="true" /></span>
          <span className="brand-copy"><strong>Civic Services</strong><small>Public services, made simpler</small></span>
        </a>

        <button
          className="menu-toggle"
          type="button"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>

        <nav className={`main-nav${menuOpen ? " is-open" : ""}`} aria-label="Main navigation">
          <a href="#services" onClick={() => setMenuOpen(false)}>Services</a>
          <a href="#popular" onClick={() => setMenuOpen(false)}>Popular tasks</a>
          <a href="#help" onClick={() => setMenuOpen(false)}>Help</a>
          <button className="sign-in-button" type="button" onClick={() => openAccount()}>
            <LockKeyhole size={16} aria-hidden="true" /> Sign in
          </button>
        </nav>
      </header>

      <main id="top">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-inner">
            <div className="hero-copy">
              <p className="eyebrow"><span className="eyebrow-dot" /> YOUR GOVERNMENT, IN ONE PLACE</p>
              <h1 id="hero-title">Public services,<br />made <em>simpler.</em></h1>
              <p className="hero-description">Find the information and services you need, all together in one trusted place.</p>
              <form className="search-form" role="search" onSubmit={handleSearch}>
                <Search size={20} aria-hidden="true" />
                <label className="visually-hidden" htmlFor="service-search">Search public services</label>
                <input
                  ref={searchRef}
                  id="service-search"
                  type="search"
                  placeholder="What do you need help with?"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setHasSearched(false);
                  }}
                />
                <button type="submit" aria-label="Search services"><ArrowRight size={19} /></button>
              </form>
              <p className="search-hint">Try “housing”, “tax”, or “documents”</p>
            </div>

            <aside className="account-prompt" aria-label="Online account">
              <div className="account-prompt-icon"><ShieldCheck size={24} aria-hidden="true" /></div>
              <p className="account-prompt-label">YOUR ONLINE ACCOUNT</p>
              <h2>One secure place for your services.</h2>
              <p>Sign in to keep track of applications and manage your details.</p>
              <button type="button" className="account-prompt-link" onClick={() => openAccount()}>
                Sign in to your account <ArrowRight size={17} aria-hidden="true" />
              </button>
            </aside>
          </div>
        </section>

        <section className="popular-section content-width" id="popular" aria-labelledby="popular-title">
          <div className="section-heading compact-heading">
            <div>
              <p className="eyebrow">A GOOD PLACE TO START</p>
              <h2 id="popular-title">Popular tasks</h2>
            </div>
          </div>
          <div className="popular-list">
            {popularTasks.map(({ title, icon: Icon, service }) => (
              <button className="popular-task" type="button" key={title} onClick={() => openService(service)}>
                <span className="popular-task-icon"><Icon size={19} aria-hidden="true" /></span>
                <span>{title}</span>
                <ArrowRight className="popular-task-arrow" size={17} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>

        <section className="services-section" id="services" aria-labelledby="services-title">
          <div className="content-width">
            <div className="section-heading">
              <div>
                <p className="eyebrow">EXPLORE BY TOPIC</p>
                <h2 id="services-title">Services for every part of life</h2>
              </div>
              <p className="section-intro">Browse by topic to find guidance, support, and the next step you need.</p>
            </div>
            {hasSearched && query.trim() && (
              <p className="results-label" aria-live="polite">
                {filteredServices.length} {filteredServices.length === 1 ? "topic" : "topics"} found for “{query.trim()}”
              </p>
            )}
            <div className="service-grid" aria-live="polite">
              {filteredServices.map(({ title, description, icon: Icon, tasks }) => (
                <button
                  className="service-card"
                  type="button"
                  key={title}
                  onClick={() => openService({ title, description, tasks })}
                >
                  <span className="service-icon"><Icon size={22} strokeWidth={1.8} aria-hidden="true" /></span>
                  <span className="service-title">{title}</span>
                  <span className="service-description">{description}</span>
                  <span className="service-card-link">Explore services <ArrowRight size={16} aria-hidden="true" /></span>
                </button>
              ))}
              {filteredServices.length === 0 && (
                <div className="empty-results">
                  <Search size={23} aria-hidden="true" />
                  <h3>No matching topics yet</h3>
                  <p>Try a broader search, or browse all services.</p>
                  <button type="button" onClick={() => { setQuery(""); setHasSearched(false); searchRef.current?.focus(); }}>
                    Clear search
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="help-band" id="help" aria-labelledby="help-title">
          <div className="content-width help-inner">
            <div className="help-icon"><Mail size={21} aria-hidden="true" /></div>
            <div>
              <p className="eyebrow">HERE TO HELP</p>
              <h2 id="help-title">Not sure where to begin?</h2>
              <p>Our service guide can help you find the right information.</p>
            </div>
            <a href="#services">Browse the service guide <ArrowRight size={17} aria-hidden="true" /></a>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="content-width footer-inner">
          <a className="footer-brand" href="#top"><Landmark size={19} aria-hidden="true" /> Civic Services</a>
          <p>Accessible public services for everyone.</p>
          <a href="#help">Accessibility <span aria-hidden="true">·</span> Privacy <span aria-hidden="true">·</span> Contact</a>
        </div>
      </footer>

      <dialog
        className="portal-dialog"
        ref={dialogRef}
        onCancel={() => setActiveDialog(null)}
        onClose={() => setActiveDialog(null)}
        onClick={(event) => { if (event.target === dialogRef.current) closeDialog(); }}
        aria-labelledby="dialog-title"
      >
        <button className="dialog-close" type="button" aria-label="Close dialog" onClick={closeDialog}>
          <X size={20} />
        </button>
        {activeDialog?.type === "service" ? (
          <div className="dialog-content">
            <span className="dialog-icon"><Landmark size={22} aria-hidden="true" /></span>
            <p className="eyebrow">SERVICE GUIDE</p>
            <h2 id="dialog-title">{activeDialog.service.title}</h2>
            <p className="dialog-description">{activeDialog.service.description}</p>
            <ul className="service-task-list">
              {activeDialog.service.tasks.map((task) => <li key={task}><CheckCircle2 size={17} aria-hidden="true" /> {task}</li>)}
            </ul>
            <button type="button" className="primary-button dialog-primary" onClick={() => openAccount()}>
              Continue with sign in <ArrowRight size={17} aria-hidden="true" />
            </button>
            <p className="dialog-footnote"><ShieldCheck size={15} aria-hidden="true" /> Secure access for personal services</p>
          </div>
        ) : (
          <div className="dialog-content">
            <span className="dialog-icon"><LockKeyhole size={21} aria-hidden="true" /></span>
            <p className="eyebrow">CIVIC SERVICES ACCOUNT</p>
            <h2 id="dialog-title">{accountMode === "signin" ? "Welcome back" : "Create your account"}</h2>
            <p className="dialog-description">{accountMode === "signin" ? "Sign in to manage your services securely." : "Create an account to keep your services together."}</p>
            <form className="account-form" onSubmit={handleAccountSubmit}>
              <label htmlFor="account-email">Email address</label>
              <span className="input-wrap"><Mail size={17} aria-hidden="true" /><input id="account-email" type="email" placeholder="you@example.com" autoComplete="email" required autoFocus /></span>
              <label htmlFor="account-password">Password</label>
              <span className="input-wrap"><LockKeyhole size={17} aria-hidden="true" /><input id="account-password" type="password" placeholder="Enter your password" autoComplete={accountMode === "signin" ? "current-password" : "new-password"} required minLength={8} /></span>
              <button className="primary-button dialog-primary" type="submit">
                {accountMode === "signin" ? "Sign in" : "Create account"} <ArrowRight size={17} aria-hidden="true" />
              </button>
              {formMessage && <p className="form-message" role="status">{formMessage}</p>}
            </form>
            <p className="account-switch">
              {accountMode === "signin" ? "New to Civic Services?" : "Already have an account?"}{" "}
              <button type="button" onClick={() => { setAccountMode(accountMode === "signin" ? "create" : "signin"); setFormMessage(""); }}>
                {accountMode === "signin" ? "Create an account" : "Sign in"}
              </button>
            </p>
            <p className="dialog-footnote"><ShieldCheck size={15} aria-hidden="true" /> Your details are protected</p>
          </div>
        )}
      </dialog>
    </div>
  );
}

export default App;