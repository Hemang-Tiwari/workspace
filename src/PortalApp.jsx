import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Clock3,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  HeartPulse,
  House,
  IdCard,
  Landmark,
  LockKeyhole,
  LoaderCircle,
  LogOut,
  Mail,
  Menu,
  Search,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import "./App.css";
import "./Portal.css";

const API_ROOT = `${import.meta.env.BASE_URL}api`;
const iconBySlug = {
  "benefits-support": HeartPulse,
  "tax-payments": CreditCard,
  "identity-documents": IdCard,
  "housing-local-services": House,
  "health-care": HeartPulse,
  "work-retirement": BriefcaseBusiness,
};
const statusLabels = {
  draft: "Draft",
  in_review: "In review",
  needs_resubmission: "Action needed",
  issued: "Completed",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};
const roleLabels = {
  intake_officer: "Intake officer",
  case_officer: "Case officer",
  approving_officer: "Approving officer",
};

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_ROOT}${path}`, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (response.status === 204) return null;
  const contentType = response.headers.get("content-type") || "";
  const result = contentType.includes("application/json") ? await response.json() : null;
  if (!response.ok) throw new Error(result?.error?.message || `Request failed (${response.status}).`);
  return result;
}

function displayDate(value) {
  if (!value) return "Not yet submitted";
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function displayMoney(amountCents, currency = "USD") {
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amountCents / 100);
}

function groupServiceFields(fields) {
  const groups = new Map();
  for (const field of fields) {
    const title = field.section || "Application details";
    if (!groups.has(title)) groups.set(title, { title, description: field.sectionDescription || "", fields: [] });
    groups.get(title).fields.push(field);
  }
  return [...groups.values()];
}

function validateServiceForm(fields, values) {
  const errors = {};
  for (const field of fields) {
    const rawValue = values[field.key];
    const empty = rawValue === undefined || rawValue === null || rawValue === "";
    if (empty) {
      if (field.required) errors[field.key] = `${field.label} is required.`;
      continue;
    }
    if (field.type === "number") {
      const number = Number(rawValue);
      if (!Number.isInteger(number)) errors[field.key] = `Enter a whole number for ${field.label.toLowerCase()}.`;
      else if ((field.min !== undefined && number < field.min) || (field.max !== undefined && number > field.max)) {
        errors[field.key] = `${field.label} must be between ${field.min} and ${field.max}.`;
      }
      continue;
    }
    const value = String(rawValue).trim();
    if (field.required && !value) errors[field.key] = `${field.label} is required.`;
    else if (field.maxLength && value.length > field.maxLength) errors[field.key] = `${field.label} must be ${field.maxLength} characters or fewer.`;
    else if (field.minLength && value.length < field.minLength) errors[field.key] = `${field.label} must be at least ${field.minLength} characters.`;
    else if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) errors[field.key] = "Enter a valid email address.";
    else if (field.type === "tel" && (!/^[+()\d.\-\s]+$/.test(value) || value.replace(/\D/g, "").length < 7)) errors[field.key] = "Enter a valid phone number.";
    else if (field.options && !field.options.includes(value)) errors[field.key] = `Choose a valid option for ${field.label.toLowerCase()}.`;
    else if (field.pattern && !new RegExp(field.pattern).test(value)) errors[field.key] = `${field.label} has an invalid format.`;
  }
  return errors;
}

function LoadingIndicator({ label }) {
  return <span className="loading-indicator" role="status"><LoaderCircle className="loading-spinner" size={17} aria-hidden="true" /><span>{label}</span></span>;
}

function FormAlert({ message }) {
  if (!message) return null;
  return <div className="form-alert" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{message}</span></div>;
}

function displayStatus(status) {
  return statusLabels[status] || status.replaceAll("_", " ");
}

function serviceIcon(slug) {
  return iconBySlug[slug] || FileText;
}

function App() {
  const [services, setServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [applications, setApplications] = useState([]);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [view, setView] = useState("home");
  const [query, setQuery] = useState("");
  const [activeDialog, setActiveDialog] = useState(null);
  const [accountMode, setAccountMode] = useState("signin");
  const [pendingService, setPendingService] = useState(null);
  const [dialogError, setDialogError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [notice, setNotice] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [searchSubmitted, setSearchSubmitted] = useState(false);
  const [decisionNote, setDecisionNote] = useState("");
  const dialogRef = useRef(null);

  const filteredServices = services.filter((service) => {
    const text = `${service.name} ${service.description} ${service.fields.map((field) => field.label).join(" ")}`;
    return text.toLowerCase().includes(query.trim().toLowerCase());
  });

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest("/services"),
      apiRequest("/auth/me").catch(() => null),
    ]).then(([catalog, session]) => {
      if (!active) return;
      setServices(catalog);
      if (session?.user) {
        setUser(session.user);
        setView("dashboard");
      }
    }).catch((error) => {
      if (active) setNotice(error.message);
    }).finally(() => {
      if (active) setServicesLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (activeDialog && !dialog.open) dialog.showModal();
    if (!activeDialog && dialog.open) dialog.close();
  }, [activeDialog]);

  useEffect(() => {
    if (!user) {
      setApplications([]);
      setApplicationsLoading(false);
      return undefined;
    }
    let active = true;
    setApplicationsLoading(true);
    const endpoint = user.accountType === "officer" ? "/officer/queue" : "/applications";
    apiRequest(endpoint).then((result) => {
      if (active) setApplications(result.applications);
    }).catch((error) => {
      if (active) setNotice(error.message);
    }).finally(() => {
      if (active) setApplicationsLoading(false);
    });
    return () => { active = false; };
  }, [user, refreshVersion]);

  useEffect(() => {
    const applicationId = activeDialog?.type === "detail" ? activeDialog.application.id : null;
    if (!user || !applicationId) return undefined;
    const stream = new EventSource(`${API_ROOT}/applications/${applicationId}/events/stream`, { withCredentials: true });
    const refresh = async () => {
      try {
        const result = await apiRequest(`/applications/${applicationId}`);
        setActiveDialog((current) => current?.type === "detail" && current.application.id === applicationId
          ? { ...current, application: result.application }
          : current);
        setRefreshVersion((version) => version + 1);
      } catch (error) {
        setNotice(error.message);
      }
    };
    stream.addEventListener("application.update", refresh);
    return () => stream.close();
  }, [user, activeDialog?.type, activeDialog?.application?.id]);

  function openAccount(mode = "signin") {
    setAccountMode(mode);
    setDialogError("");
    setFieldErrors({});
    setActiveDialog({ type: "account" });
  }

  function closeDialog() {
    const wasPayment = activeDialog?.type === "payment";
    if (dialogRef.current?.open) dialogRef.current.close();
    setActiveDialog(null);
    setDialogError("");
    setDecisionNote("");
    if (wasPayment) {
      setView("dashboard");
      setRefreshVersion((version) => version + 1);
      setNotice("Your application is saved. You can resume payment from your applications list.");
    }
  }

  function startApplication(service) {
    setDialogError("");
    if (!user) {
      setPendingService(service);
      openAccount("register");
      return;
    }
    if (user.accountType !== "citizen") {
      setNotice("Sign in with a citizen account to submit an application.");
      return;
    }
    setActiveDialog({ type: "application", service, formData: {}, mode: "new" });
  }

  async function handleAccountSubmit(event) {
    event.preventDefault();
    setDialogError("");
    const form = new FormData(event.currentTarget);
    const registering = accountMode === "register";
    const email = String(form.get("email") || "").trim();
    const password = String(form.get("password") || "");
    if (registering && String(form.get("displayName") || "").trim().length < 2) {
      setDialogError("Enter your name using at least 2 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setDialogError("Enter a valid email address.");
      return;
    }
    if (registering && (password.length < 12 || new TextEncoder().encode(password).length > 72)) {
      setDialogError("Choose a password between 12 and 72 bytes.");
      return;
    }
    if (!registering && !password) {
      setDialogError("Enter your password to sign in.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiRequest(registering ? "/auth/register" : "/auth/login", {
        method: "POST",
        body: registering
          ? { displayName: form.get("displayName"), email, password }
          : { email, password },
      });
      setUser(result.user);
      setView("dashboard");
      setRefreshVersion((version) => version + 1);
      setNotice(`Signed in as ${result.user.displayName}.`);
      if (pendingService && result.user.accountType === "citizen") {
        setActiveDialog({ type: "application", service: pendingService, formData: {}, mode: "new" });
        setPendingService(null);
      } else {
        setPendingService(null);
        closeDialog();
      }
    } catch (error) {
      setDialogError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setApplications([]);
      setView("home");
      setNotice("You have signed out.");
    }
  }

  async function loadApplication(applicationId) {
    const result = await apiRequest(`/applications/${applicationId}`);
    setActiveDialog({ type: "detail", application: result.application });
    setDialogError("");
    setDecisionNote("");
  }

  async function handleApplicationSubmit(event) {
    event.preventDefault();
    if (!activeDialog?.service) return;
    const formData = activeDialog.formData || {};
    const errors = validateServiceForm(activeDialog.service.fields, formData);
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      setDialogError("Please review the highlighted fields before continuing.");
      const firstInvalidField = activeDialog.service.fields.find((field) => errors[field.key]);
      requestAnimationFrame(() => document.getElementById(`field-${firstInvalidField.key}`)?.focus());
      return;
    }
    setBusy(true);
    setDialogError("");
    setFieldErrors({});
    try {
      let applicationId = activeDialog.applicationId;
      if (activeDialog.mode === "resubmit") {
        await apiRequest(`/applications/${applicationId}/resubmit`, { method: "POST", body: { formData } });
      } else {
        if (applicationId) {
          await apiRequest(`/applications/${applicationId}`, { method: "PATCH", body: { formData } });
        } else {
          const draft = await apiRequest("/applications", {
            method: "POST",
            body: { serviceSlug: activeDialog.service.slug, formData },
          });
          applicationId = draft.id;
        }
        setActiveDialog({
          type: "payment",
          service: activeDialog.service,
          applicationId,
          paymentResult: null,
        });
        return;
      }
      closeDialog();
      setView("dashboard");
      setRefreshVersion((version) => version + 1);
      setNotice("Your application has been submitted and assigned for review.");
    } catch (error) {
      setDialogError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function simulatePayment(outcome) {
    if (activeDialog?.type !== "payment") return;
    setBusy(true);
    setDialogError("");
    try {
      const result = await apiRequest(`/applications/${activeDialog.applicationId}/payments/simulate`, {
        method: "POST",
        body: { outcome },
      });
      if (result.status === "payment_failed") {
        setActiveDialog((current) => ({ ...current, paymentResult: result.payment }));
        setRefreshVersion((version) => version + 1);
        return;
      }
      closeDialog();
      setView("dashboard");
      setRefreshVersion((version) => version + 1);
      setNotice("Sandbox payment succeeded. Your application is now in review.");
    } catch (error) {
      setDialogError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function withdrawApplication(applicationId) {
    setBusy(true);
    try {
      await apiRequest(`/applications/${applicationId}/withdraw`, { method: "POST", body: {} });
      await loadApplication(applicationId);
      setRefreshVersion((version) => version + 1);
      setNotice("Application withdrawn.");
    } catch (error) {
      setDialogError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitOfficerDecision(decision) {
    if (!activeDialog?.application) return;
    setBusy(true);
    setDialogError("");
    try {
      await apiRequest(`/officer/applications/${activeDialog.application.id}/decision`, {
        method: "POST",
        body: { decision, note: decisionNote },
      });
      await loadApplication(activeDialog.application.id);
      setRefreshVersion((version) => version + 1);
      setNotice("Review decision recorded.");
    } catch (error) {
      setDialogError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function downloadCertificate(applicationId) {
    setBusy(true);
    try {
      const response = await fetch(`${API_ROOT}/applications/${applicationId}/certificate`, { credentials: "same-origin" });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error?.message || "Could not download the certificate.");
      }
      const file = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = file;
      link.download = `${activeDialog.application.certificate.certificateNumber}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(file);
    } catch (error) {
      setDialogError(error.message);
    } finally {
      setBusy(false);
    }
  }

  function handleSearch(event) {
    event.preventDefault();
    setSearchSubmitted(true);
    document.getElementById("services")?.scrollIntoView({ behavior: "smooth" });
  }

  const isOfficer = user?.accountType === "officer";
  const activeService = activeDialog?.service;
  const activeFormGroups = activeService ? groupServiceFields(activeService.fields) : [];
  const activeApplication = activeDialog?.type === "detail" ? activeDialog.application : null;

  return (
    <div className="site-shell">
      <div className="utility-bar">
        <div className="utility-inner">
          <span><ShieldCheck size={15} aria-hidden="true" /> Official public service portal</span>
          <a href="#help">Help and contact <ExternalLink size={13} aria-hidden="true" /></a>
        </div>
      </div>

      <header className="site-header">
        <button className="brand portal-brand" type="button" onClick={() => { setView("home"); setMenuOpen(false); }} aria-label="Civic Services home">
          <span className="brand-mark"><Landmark size={23} strokeWidth={1.8} aria-hidden="true" /></span>
          <span className="brand-copy"><strong>Civic Services</strong><small>Public services, made simpler</small></span>
        </button>
        <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-label={menuOpen ? "Close navigation" : "Open navigation"} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav className={`main-nav${menuOpen ? " is-open" : ""}`} aria-label="Main navigation">
          <button type="button" onClick={() => { setView("home"); setMenuOpen(false); }}>Services</button>
          {user && <button type="button" onClick={() => { setView("dashboard"); setMenuOpen(false); }}>{isOfficer ? "Review queue" : "My applications"}</button>}
          <a href="#help" onClick={() => setMenuOpen(false)}>Help</a>
          {user ? (
            <>
              <span className="header-user"><UserRound size={15} aria-hidden="true" /> {user.displayName}</span>
              <button className="sign-in-button" type="button" onClick={signOut}><LogOut size={15} aria-hidden="true" /> Sign out</button>
            </>
          ) : (
            <button className="sign-in-button" type="button" onClick={() => openAccount("signin")}><LockKeyhole size={16} aria-hidden="true" /> Sign in</button>
          )}
        </nav>
      </header>

      {notice && <div className="portal-notice" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}><X size={15} /></button></div>}

      <main id="top">
        {view === "home" ? (
          <>
            <section className="hero" aria-labelledby="hero-title">
              <div className="hero-inner">
                <div className="hero-copy">
                  <p className="eyebrow"><span className="eyebrow-dot" /> YOUR GOVERNMENT, IN ONE PLACE</p>
                  <h1 id="hero-title">Public services,<br />made <em>simpler.</em></h1>
                  <p className="hero-description">Find the information and services you need, all together in one trusted place.</p>
                  <form className="search-form" role="search" onSubmit={handleSearch}>
                    <Search size={20} aria-hidden="true" />
                    <label className="visually-hidden" htmlFor="service-search">Search public services</label>
                    <input id="service-search" type="search" placeholder="What do you need help with?" value={query} onChange={(event) => { setQuery(event.target.value); setSearchSubmitted(false); }} />
                    <button type="submit" aria-label="Search services"><ArrowRight size={19} /></button>
                  </form>
                  <p className="search-hint">Try “housing”, “tax”, or “documents”</p>
                </div>
                <aside className="account-prompt" aria-label="Online account">
                  <div className="account-prompt-icon"><ShieldCheck size={24} aria-hidden="true" /></div>
                  <p className="account-prompt-label">YOUR ONLINE ACCOUNT</p>
                  <h2>{user ? "Your services, all together." : "One secure place for your services."}</h2>
                  <p>{user ? "Track applications and manage your services." : "Sign in to keep track of applications and manage your details."}</p>
                  <button type="button" className="account-prompt-link" onClick={() => user ? setView("dashboard") : openAccount("register")}>
                    {user ? "Open your dashboard" : "Create your account"} <ArrowRight size={17} aria-hidden="true" />
                  </button>
                </aside>
              </div>
            </section>

            <section className="popular-section content-width" id="popular" aria-labelledby="popular-title">
              <div className="section-heading compact-heading"><div><p className="eyebrow">A GOOD PLACE TO START</p><h2 id="popular-title">Popular tasks</h2></div></div>
              <div className="popular-list">
                {[
                  { title: "Track an application", icon: FileText, action: () => user ? setView("dashboard") : openAccount("signin") },
                  { title: "Make a payment", icon: CreditCard, action: () => setNotice("All currently available services have no application fee.") },
                  { title: "Book an appointment", icon: CalendarDays, action: () => setNotice("Appointment booking is not available for these services yet.") },
                ].map(({ title, icon: Icon, action }) => (
                  <button className="popular-task" type="button" key={title} onClick={action}>
                    <span className="popular-task-icon"><Icon size={19} aria-hidden="true" /></span><span>{title}</span><ArrowRight className="popular-task-arrow" size={17} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>

            <section className="services-section" id="services" aria-labelledby="services-title">
              <div className="content-width">
                <div className="section-heading">
                  <div><p className="eyebrow">EXPLORE BY TOPIC</p><h2 id="services-title">Services for every part of life</h2></div>
                  <p className="section-intro">Browse by topic to find guidance, support, and the next step you need.</p>
                </div>
                {searchSubmitted && query.trim() && <p className="results-label" aria-live="polite">{filteredServices.length} {filteredServices.length === 1 ? "topic" : "topics"} found for “{query.trim()}”</p>}
                <div className="service-grid" aria-live="polite">
                  {servicesLoading ? (
                    <div className="service-grid-skeleton" aria-label="Loading services">
                      {Array.from({ length: 6 }, (_, index) => <div className="service-skeleton" key={index}><span /><i /><i /><b /></div>)}
                    </div>
                  ) : filteredServices.map((service) => {
                    const Icon = serviceIcon(service.slug);
                    return (
                      <button className="service-card" type="button" key={service.id} onClick={() => setActiveDialog({ type: "service", service })}>
                        <span className="service-icon"><Icon size={22} strokeWidth={1.8} aria-hidden="true" /></span>
                        <span className="service-title">{service.name}</span>
                        <span className="service-description">{service.description}</span>
                        <span className="service-card-link">Explore and apply <ArrowRight size={16} aria-hidden="true" /></span>
                        <span className="service-fee">No fee</span>
                      </button>
                    );
                  })}
                  {!servicesLoading && filteredServices.length === 0 && <div className="empty-results"><Search size={23} aria-hidden="true" /><h3>No matching topics yet</h3><p>Try a broader search, or browse all services.</p><button type="button" onClick={() => { setQuery(""); setSearchSubmitted(false); }}>Clear search</button></div>}
                </div>
              </div>
            </section>
          </>
        ) : (
          <section className="dashboard-section content-width" aria-labelledby="dashboard-title">
            <button type="button" className="back-link" onClick={() => setView("home")}><ArrowLeft size={16} /> Back to services</button>
            <div className="dashboard-heading">
              <div><p className="eyebrow">{isOfficer ? roleLabels[user.officerRole] || "OFFICER WORKSPACE" : "CITIZEN ACCOUNT"}</p><h1 id="dashboard-title">{isOfficer ? "Review queue" : "Your applications"}</h1><p>{isOfficer ? "Applications currently assigned to you." : "See each application, its progress, and any action needed."}</p></div>
              {!isOfficer && <button className="primary-button dashboard-new" type="button" onClick={() => setView("home")}><FileText size={17} /> Find a service <ArrowRight size={16} /></button>}
            </div>
            <div className="dashboard-summary" aria-label="Application counts">
              <div><span className="summary-number">{applications.length}</span><span>{isOfficer ? "Assigned to you" : "Total applications"}</span></div>
              <div><span className="summary-number">{applications.filter((item) => item.status === "in_review").length}</span><span>In review</span></div>
              <div><span className="summary-number">{applications.filter((item) => item.status === "needs_resubmission").length}</span><span>Action needed</span></div>
            </div>
            {applicationsLoading ? (
              <div className="application-list-skeleton" aria-label="Loading applications">
                {Array.from({ length: 3 }, (_, index) => <div className="application-skeleton" key={index}><span /><i /><b /></div>)}
              </div>
            ) : applications.length ? (
              <div className="application-list">
                {applications.map((application) => {
                  const Icon = serviceIcon(application.service_slug);
                  return (
                    <button className="application-row" type="button" key={application.id} onClick={() => loadApplication(application.id).catch((error) => setNotice(error.message))}>
                      <span className="application-row-icon"><Icon size={20} aria-hidden="true" /></span>
                      <span className="application-row-main"><strong>{application.service_name}</strong><small>{application.reference_number}{isOfficer ? ` · ${application.citizen_name}` : ""}</small></span>
                      <span className="application-row-progress">{application.current_step_title || "Not submitted"}<small>Updated {displayDate(application.updated_at)}</small></span>
                      <span className={`status-pill status-${application.status}`}>{displayStatus(application.status)}</span>
                      <ArrowRight className="application-row-arrow" size={17} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="dashboard-empty"><span><FileText size={23} aria-hidden="true" /></span><h2>{isOfficer ? "Your queue is clear" : "No applications yet"}</h2><p>{isOfficer ? "New work will appear here when an application is assigned to your role." : "Choose a service to begin an application. You can return here to track it."}</p>{!isOfficer && <button className="text-action" type="button" onClick={() => setView("home")}>Browse services <ArrowRight size={16} /></button>}</div>
            )}
          </section>
        )}

        <section className="help-band" id="help" aria-labelledby="help-title"><div className="content-width help-inner"><div className="help-icon"><Mail size={21} aria-hidden="true" /></div><div><p className="eyebrow">HERE TO HELP</p><h2 id="help-title">Not sure where to begin?</h2><p>Our service guide can help you find the right information.</p></div><a href="#services" onClick={() => setView("home")}>Browse the service guide <ArrowRight size={17} aria-hidden="true" /></a></div></section>
      </main>

      <footer className="site-footer"><div className="content-width footer-inner"><a className="footer-brand" href="#top"><Landmark size={19} aria-hidden="true" /> Civic Services</a><p>Accessible public services for everyone.</p><a href="#help">Accessibility <span aria-hidden="true">·</span> Privacy <span aria-hidden="true">·</span> Contact</a></div></footer>

      <dialog className={`portal-dialog${["detail", "application", "payment"].includes(activeDialog?.type) ? " portal-dialog-wide" : ""}`} ref={dialogRef} onCancel={() => setActiveDialog(null)} onClose={() => setActiveDialog(null)} onClick={(event) => { if (event.target === dialogRef.current) closeDialog(); }}>
        <button className="dialog-close" type="button" aria-label="Close dialog" onClick={closeDialog}><X size={20} /></button>
        {activeDialog?.type === "account" && (
          <div className="dialog-content">
            <span className="dialog-icon"><LockKeyhole size={21} aria-hidden="true" /></span>
            <p className="eyebrow">CIVIC SERVICES ACCOUNT</p>
            <h2>{accountMode === "signin" ? "Welcome back" : "Create your account"}</h2>
            <p className="dialog-description">{accountMode === "signin" ? "Sign in to manage your services securely." : "Create a citizen account to save and track applications."}</p>
            <form className="account-form" noValidate onSubmit={handleAccountSubmit}>
              {accountMode === "register" && <><label htmlFor="account-name">Full name</label><span className="input-wrap"><UserRound size={17} aria-hidden="true" /><input id="account-name" name="displayName" autoComplete="name" minLength={2} maxLength={120} required autoFocus /></span></>}
              <label htmlFor="account-email">Email address</label><span className="input-wrap"><Mail size={17} aria-hidden="true" /><input id="account-email" name="email" type="email" placeholder="you@example.com" autoComplete="email" required autoFocus={accountMode === "signin"} /></span>
              <label htmlFor="account-password">Password</label><span className="input-wrap"><LockKeyhole size={17} aria-hidden="true" /><input id="account-password" name="password" type="password" placeholder="At least 12 characters" autoComplete={accountMode === "signin" ? "current-password" : "new-password"} minLength={accountMode === "signin" ? 1 : 12} required /></span>
              <button className="primary-button dialog-primary" type="submit" disabled={busy}>{busy ? <LoadingIndicator label="Securing your session..." /> : <>{accountMode === "signin" ? "Sign in" : "Create account"} <ArrowRight size={17} aria-hidden="true" /></>}</button>
              <FormAlert message={dialogError} />
            </form>
            <p className="account-switch">{accountMode === "signin" ? "New to Civic Services?" : "Already have an account?"} <button type="button" onClick={() => { setAccountMode(accountMode === "signin" ? "register" : "signin"); setDialogError(""); }}> {accountMode === "signin" ? "Create an account" : "Sign in"}</button></p>
            <p className="dialog-footnote"><ShieldCheck size={15} aria-hidden="true" /> Passwords are securely hashed</p>
          </div>
        )}
        {activeDialog?.type === "service" && (
          <div className="dialog-content">
            <span className="dialog-icon">{React.createElement(serviceIcon(activeDialog.service.slug), { size: 22, "aria-hidden": true })}</span>
            <p className="eyebrow">SERVICE GUIDE</p><h2 id="dialog-title">{activeDialog.service.name}</h2><p className="dialog-description">{activeDialog.service.description}</p>
            <div className="service-dialog-meta"><span><CreditCard size={15} /> No application fee</span><span><Clock3 size={15} /> Track every review step</span></div>
            <ul className="service-task-list">{activeDialog.service.fields.map((field) => <li key={field.key}><CheckCircle2 size={17} aria-hidden="true" /> {field.label}</li>)}</ul>
            <button type="button" className="primary-button dialog-primary" onClick={() => startApplication(activeDialog.service)}>Start application <ArrowRight size={17} aria-hidden="true" /></button>
            <p className="dialog-footnote"><ShieldCheck size={15} aria-hidden="true" /> Your details are visible only to you and assigned officers</p>
          </div>
        )}
        {activeDialog?.type === "application" && activeService && (
          <div className="dialog-content">
            <span className="dialog-icon"><FileText size={21} aria-hidden="true" /></span>
            <p className="eyebrow">{activeDialog.mode === "resubmit" ? "UPDATE YOUR APPLICATION" : "NEW APPLICATION · NO FEE"}</p>
            <h2 id="dialog-title">{activeService.name}</h2>
            <p className="dialog-description">{activeDialog.mode === "resubmit" ? "Update the requested information and return it to your assigned officer." : "Complete the form to submit your application for review."}</p>
            <div className="application-form-heading"><span className="form-progress-icon"><FileText size={17} aria-hidden="true" /></span><span><strong>Application form</strong><small>Complete each section. Fields marked required must be filled in.</small></span></div>
            <form className="application-form" noValidate onSubmit={handleApplicationSubmit}>
              {activeFormGroups.map((group, groupIndex) => (
                <fieldset className="form-section" key={group.title}>
                  <legend><span className="form-section-number">{String(groupIndex + 1).padStart(2, "0")}</span><span>{group.title}</span></legend>
                  {group.description && <p className="form-section-description">{group.description}</p>}
                  <div className="form-section-fields">
                    {group.fields.map((field) => {
                      const error = fieldErrors[field.key];
                      const describedBy = [field.helpText ? `field-help-${field.key}` : null, error ? `field-error-${field.key}` : null].filter(Boolean).join(" ") || undefined;
                      const updateValue = (value) => {
                        setActiveDialog((current) => ({ ...current, formData: { ...current.formData, [field.key]: value } }));
                        if (fieldErrors[field.key]) setFieldErrors((current) => ({ ...current, [field.key]: undefined }));
                      };
                      return (
                        <label className={`form-field${field.type === "textarea" ? " form-field-wide" : ""}${error ? " has-error" : ""}`} key={field.key} htmlFor={`field-${field.key}`}>
                          <span>{field.label}{field.required && <b aria-hidden="true"> *</b>}</span>
                          {field.type === "select" ? (
                            <select id={`field-${field.key}`} aria-invalid={Boolean(error)} aria-describedby={describedBy} required={field.required} value={activeDialog.formData?.[field.key] || ""} onChange={(event) => updateValue(event.target.value)}>
                              <option value="">Choose an option</option>{field.options.map((option) => <option value={option} key={option}>{option}</option>)}
                            </select>
                          ) : field.type === "textarea" ? (
                            <textarea id={`field-${field.key}`} aria-invalid={Boolean(error)} aria-describedby={describedBy} rows={field.maxLength > 1000 ? 4 : 3} required={field.required} maxLength={field.maxLength} placeholder={field.placeholder || ""} value={activeDialog.formData?.[field.key] || ""} onChange={(event) => updateValue(event.target.value)} />
                          ) : (
                            <input id={`field-${field.key}`} aria-invalid={Boolean(error)} aria-describedby={describedBy} type={field.type} required={field.required} min={field.min} max={field.max} maxLength={field.maxLength} minLength={field.minLength} placeholder={field.placeholder || ""} value={activeDialog.formData?.[field.key] || ""} onChange={(event) => updateValue(event.target.value)} />
                          )}
                          {field.helpText && <small className="form-help" id={`field-help-${field.key}`}>{field.helpText}</small>}
                          {error && <small className="field-error" id={`field-error-${field.key}`}><CircleAlert size={14} aria-hidden="true" /> {error}</small>}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
              <div className="fee-notice"><CheckCircle2 size={17} aria-hidden="true" /> There is no fee for this application.</div>
              <FormAlert message={dialogError} />
              <div className="dialog-actions"><button className="secondary-button" type="button" onClick={closeDialog}>Cancel</button><button className="primary-button" type="submit" disabled={busy}>{busy ? <LoadingIndicator label="Saving application..." /> : <>{activeDialog.mode === "resubmit" ? "Resubmit application" : "Continue to payment"} <ArrowRight size={17} aria-hidden="true" /></>}</button></div>
            </form>
          </div>
        )}
        {activeDialog?.type === "payment" && (
          <div className="dialog-content payment-dialog">
            <span className="dialog-icon"><CreditCard size={21} aria-hidden="true" /></span>
            <p className="eyebrow">SANDBOX PAYMENT · NO REAL CHARGE</p>
            <h2 id="dialog-title">Confirm application payment</h2>
            <p className="dialog-description">Choose a simulated result to test the application flow. A failed result is saved so you can retry.</p>
            <div className="payment-order-summary">
              <span className="payment-order-icon"><FileText size={18} aria-hidden="true" /></span>
              <span><strong>{activeDialog.service.name}</strong><small>Application fee</small></span>
              <b>{displayMoney(activeDialog.service.feeCents ?? activeDialog.paymentResult?.amountCents ?? 0)}</b>
            </div>
            <div className="sandbox-gateway-note"><ShieldCheck size={17} aria-hidden="true" /><span>Sandbox proxy gateway <small>Test mode · no card details or external provider</small></span></div>
            {activeDialog.paymentResult?.outcome === "failure" && (
              <div className="payment-result payment-result-failed" role="status">
                <CircleAlert size={19} aria-hidden="true" />
                <span><strong>Simulated payment failed</strong><small>No charge was made. Your application is saved and has not entered review. Try again when ready.</small><small>Reference: {activeDialog.paymentResult.providerReference}</small></span>
              </div>
            )}
            <FormAlert message={dialogError} />
            <div className="payment-outcomes">
              <button type="button" className="primary-button payment-success" onClick={() => simulatePayment("success")} disabled={busy}>
                {busy ? <LoadingIndicator label="Processing sandbox result..." /> : <><CheckCircle2 size={17} aria-hidden="true" /> Simulate success</>}
              </button>
              <button type="button" className="secondary-button payment-failure" onClick={() => simulatePayment("failure")} disabled={busy}>
                {busy ? <LoadingIndicator label="Processing..." /> : <><CircleAlert size={17} aria-hidden="true" /> Simulate failure</>}
              </button>
            </div>
            <p className="dialog-footnote"><ShieldCheck size={15} aria-hidden="true" /> Successful simulation submits your application for officer review</p>
          </div>
        )}
        {activeApplication && (
          <div className="dialog-content application-detail">
            <span className="dialog-icon"><FileText size={21} aria-hidden="true" /></span>
            <p className="eyebrow">APPLICATION {activeApplication.referenceNumber}</p>
            <h2 id="dialog-title">{activeApplication.serviceName}</h2>
            <div className="detail-summary"><span className={`status-pill status-${activeApplication.status}`}>{displayStatus(activeApplication.status)}</span><span>Updated {displayDate(activeApplication.updatedAt)}</span></div>
            {activeApplication.status === "needs_resubmission" && user?.accountType === "citizen" && <div className="action-needed"><CircleAlert size={18} /><div><strong>More information needed</strong><p>{[...activeApplication.events].reverse().find((event) => event.type === "changes_requested")?.metadata?.note || "Update the requested information below."}</p></div></div>}
            <div className="detail-columns"><section><h3>Application details</h3><dl className="application-data">{activeApplication.fields.map((field) => <div key={field.key}><dt>{field.label}</dt><dd>{activeApplication.formData[field.key] || "Not provided"}</dd></div>)}</dl></section><section><h3>Review progress</h3><ol className="review-timeline">{activeApplication.steps.length ? activeApplication.steps.map((step) => <li className={`timeline-step timeline-${step.state}`} key={step.id}><span className="timeline-marker">{step.state === "approved" ? <CheckCircle2 size={17} /> : step.state === "in_review" ? <Clock3 size={17} /> : <span>{step.position}</span>}</span><div><strong>{step.title}</strong><small>{roleLabels[step.officerRole] || step.officerRole}{step.officerName ? ` · ${step.officerName}` : ""}</small>{step.state === "needs_resubmission" && step.decisionNote && <p>{step.decisionNote}</p>}</div><span className="timeline-state">{displayStatus(step.state)}</span></li>) : <li className="timeline-step"><span className="timeline-marker"><span>1</span></span><div><strong>Draft</strong><small>Submit this application to begin review.</small></div></li>}</ol></section></div>
            <section className="event-history"><h3>Activity</h3><ol>{activeApplication.events.map((event) => <li key={event.id}><span className="event-dot" /><div><p>{event.message}</p><small>{displayDate(event.createdAt)}{event.actorName ? ` · ${event.actorName}` : ""}</small></div></li>)}</ol></section>
            {activeApplication.paymentAttempts.length > 0 && <section className="payment-history"><h3>Payment attempts</h3><ol>{activeApplication.paymentAttempts.map((attempt) => <li key={attempt.attemptNumber}><span className={`payment-attempt-mark payment-attempt-${attempt.outcome}`}>{attempt.outcome === "success" ? <CheckCircle2 size={16} /> : <CircleAlert size={16} />}</span><span><strong>{attempt.outcome === "success" ? "Simulated success" : "Simulated failure"}</strong><small>Attempt {attempt.attemptNumber} · {attempt.providerReference}</small></span><b>{displayMoney(attempt.amountCents, attempt.currency)}</b></li>)}</ol></section>}
            {activeApplication.certificate && <div className="certificate-panel"><BadgeCheck size={21} /><div><strong>Certificate issued</strong><small>{activeApplication.certificate.certificateNumber}</small></div><button type="button" className="icon-text-button" onClick={() => downloadCertificate(activeApplication.id)} disabled={busy}>{busy ? <LoadingIndicator label="Preparing PDF..." /> : <><Download size={16} /> Download PDF</>}</button></div>}
            <FormAlert message={dialogError} />
            <div className="dialog-actions detail-actions">
              {user?.accountType === "citizen" && activeApplication.status === "needs_resubmission" && <button className="primary-button" type="button" onClick={() => { setDialogError(""); setActiveDialog({ type: "application", mode: "resubmit", applicationId: activeApplication.id, service: { slug: activeApplication.serviceSlug, name: activeApplication.serviceName, fields: activeApplication.fields }, formData: activeApplication.formData }); }}>Update and resubmit <ArrowRight size={16} /></button>}
              {user?.accountType === "citizen" && activeApplication.status === "draft" && <button className="primary-button" type="button" onClick={() => { setDialogError(""); setActiveDialog({ type: "application", mode: "edit", applicationId: activeApplication.id, service: { slug: activeApplication.serviceSlug, name: activeApplication.serviceName, fields: activeApplication.fields }, formData: activeApplication.formData }); }}>Continue draft <ArrowRight size={16} /></button>}
              {user?.accountType === "citizen" && activeApplication.status === "payment_failed" && <button className="primary-button" type="button" onClick={() => { setDialogError(""); setActiveDialog({ type: "payment", applicationId: activeApplication.id, service: { name: activeApplication.serviceName, feeCents: activeApplication.feeCents }, paymentResult: activeApplication.paymentAttempts.at(-1) }); }}>Retry sandbox payment <ArrowRight size={16} /></button>}
              {user?.accountType === "citizen" && !["issued", "rejected", "withdrawn"].includes(activeApplication.status) && <button className="secondary-button danger-button" type="button" onClick={() => withdrawApplication(activeApplication.id)} disabled={busy}>Withdraw application</button>}
              {user?.accountType === "officer" && activeApplication.status === "in_review" && (
                <div className="officer-decision">
                  <label htmlFor="decision-note">Note for the applicant or next officer</label><textarea id="decision-note" rows="2" maxLength="2000" value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="Required for a rejection or change request; optional for approval." />
                  <div className="officer-actions"><button type="button" className="secondary-button danger-button" onClick={() => submitOfficerDecision("reject")} disabled={busy}>Reject</button><button type="button" className="secondary-button" onClick={() => submitOfficerDecision("request_changes")} disabled={busy}>Request changes</button>{activeApplication.steps.find((step) => step.state === "in_review")?.position > 1 && <button type="button" className="secondary-button" onClick={() => submitOfficerDecision("return_to_previous")} disabled={busy}>Return to previous officer</button>}<button type="button" className="primary-button" onClick={() => submitOfficerDecision("approve")} disabled={busy}>Approve step <ArrowRight size={16} /></button></div>
                </div>
              )}
            </div>
            <p className="dialog-footnote"><ShieldCheck size={15} aria-hidden="true" /> Changes are recorded in the application activity history</p>
          </div>
        )}
      </dialog>
    </div>
  );
}

export default App;