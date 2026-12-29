import { useNavigate } from "react-router-dom";
import styles from "./LandingPage.module.css";

const FEATURES = [
  {
    title: "Real-Time Delivery",
    description: "Messages are stored first and fanned out reliably across connected sessions.",
    iconPath: "M13 10V3L4 14h7v7l9-11h-7z",
  },
  {
    title: "Member-Scoped Access",
    description: "Only members of a conversation can read, search, or modify its messages.",
    iconPath: "M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z",
  },
  {
    title: "Calm Workspace",
    description: "A focused messaging layout built for fast scanning without visual clutter.",
    iconPath: "M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z",
  },
];

const BrandLogo = () => (
  <div className={styles.brand}>
    <div className={styles.brandIcon}>
      <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
    </div>
    <span className={styles.brandName}>ChatApp</span>
  </div>
);

const HeroPreviewCard = () => (
  <div className={styles.previewCard}>
    <div className={styles.previewHeader}>
      <div className={styles.previewAvatar}>T</div>
      <div>
        <p className={styles.previewTitle}>Team Chat</p>
        <p className={styles.previewSub}>online</p>
      </div>
    </div>
    <div className={styles.previewCanvas}>
      <div className={styles.sampleIn}>Are we ready to ship the update?</div>
      <div className={styles.sampleOut}>All checks passed. Ready whenever you are.</div>
      <div className={styles.sampleIn}>Great, let us roll it out now.</div>
    </div>
  </div>
);

const FeaturesSection = () => (
  <section className={styles.features}>
    <div className={styles.featuresInner}>
      <div className={styles.featuresGrid}>
        {FEATURES.map((feature) => (
          <div key={feature.title} className={styles.featureCard}>
            <div className={styles.featureIcon}>
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={feature.iconPath} />
              </svg>
            </div>
            <h3 className={styles.featureTitle}>{feature.title}</h3>
            <p className={styles.featureDesc}>{feature.description}</p>
          </div>
        ))}
      </div>
    </div>
  </section>
);

export default function LandingPage() {
  const navigate = useNavigate();

  return (
    <div className={styles.page}>
      <nav className={styles.nav}>
        <BrandLogo />
        <button type="button" onClick={() => navigate("/login")} className={styles.navAction}>
          Log in
        </button>
      </nav>

      <section className={styles.hero}>
        <div>
          <h1 className={styles.heroTitle}>
            Simple messaging. <span className={styles.heroAccent}>Private by default.</span>
          </h1>
          <p className={styles.heroLead}>
            Fast direct messages and group rooms with durable delivery, reconnect sync, and a clean workspace.
          </p>
          <div className={styles.ctaRow}>
            <button type="button" onClick={() => navigate("/login")} className={styles.primaryCta}>
              Start Chatting
            </button>
            <button type="button" onClick={() => navigate("/signup")} className={styles.secondaryCta}>
              Create Account
            </button>
          </div>
        </div>
        <HeroPreviewCard />
      </section>

      <FeaturesSection />

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>© 2026 ChatApp</span>
          <div className={styles.footerLinks}>
            <a href="#" className={styles.footerLink}>Privacy Policy</a>
            <a href="#" className={styles.footerLink}>Terms of Service</a>
            <a href="#" className={styles.footerLink}>Contact</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
