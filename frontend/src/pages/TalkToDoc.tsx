import { FacebookIcon, LeafIcon, PhoneIcon, TikTokIcon, XIcon, YouTubeIcon } from '../components/Icons';
import { STORE, useDocumentTitle } from '../lib/format';

const WHATSAPP_NUMBER = '254729580901';
const WHATSAPP_DISPLAY = '+254 729 580901';
const EMAIL = 'mstephen606@gmail.com';
const WHATSAPP_LINK = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Hello Mzima Wellness, I would like to talk to the doctor/nutritionist.')}`;

const SOCIALS = [
  { name: 'Facebook', href: 'https://www.facebook.com/stephen.gachoki.3', className: 'social-facebook', Icon: FacebookIcon },
  { name: 'X', href: 'https://x.com/SteveBlessing1', className: 'social-x', Icon: XIcon },
  { name: 'TikTok', href: 'https://vt.tiktok.com/ZSGvkBq7C/', className: 'social-tiktok', Icon: TikTokIcon },
  { name: 'YouTube', href: 'https://youtube.com/@steveblessingworshiper6040?si=BB7XShUZ-asYbjid', className: 'social-youtube', Icon: YouTubeIcon },
] as const;

const SERVICES = [
  {
    title: 'Personalized Nutrition Plans',
    text: 'Get a practical eating plan tailored to your goals, lifestyle, and health needs — simple, local, and sustainable.',
  },
  {
    title: 'Weight & Wellness Management',
    text: 'Friendly guidance on healthy weight goals with balanced nutrition habits you can maintain every day.',
  },
  {
    title: 'Supplement Guidance',
    text: 'Not sure what to take? Get professional advice on choosing supplements that fit your body and routine.',
  },
  {
    title: 'Digestive & Gut Health',
    text: 'Support for common concerns like bloating, low energy, and everyday food choices that help you feel your best.',
  },
  {
    title: 'Lifestyle & Preventive Wellness',
    text: 'Small daily changes that add up — from hydration and sleep to better food choices for long-term wellbeing.',
  },
  {
    title: 'Follow-up Support',
    text: 'Continued check-ins to help you stay on track and adjust your plan as your needs change.',
  },
];

export default function TalkToDoc() {
  useDocumentTitle('Talk To Doc');

  return (
    <div className="talk-doc">
      <section className="talk-doc-hero">
        <div className="container talk-doc-hero-inner">
          <div className="talk-doc-copy">
            <span className="eyebrow">
              <LeafIcon size={16} /> Nutrition &amp; wellness guidance
            </span>
            <h1>
              Talk to <em>Doc</em>
            </h1>
            <p className="hero-lead">
              Your health journey deserves personal guidance. Speak with our nutritionist for friendly,
              professional advice on nutrition, wellness, and the right products for your goals.
            </p>
            <div className="talk-doc-actions">
              <a className="btn btn-primary btn-lg" href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer">
                <PhoneIcon size={18} /> WhatsApp the Doc
              </a>
              <a className="btn btn-outline btn-lg" href={`tel:+${WHATSAPP_NUMBER}`}>
                Call {WHATSAPP_DISPLAY}
              </a>
            </div>
            <p className="talk-doc-note muted small">
              For medical emergencies, please contact your nearest hospital or emergency service.
            </p>
          </div>

          <div className="talk-doc-visual">
            <div className="talk-doc-image-wrap">
              <img src="/contact-service.jfif" alt="Talk to our nutritionist at Mzima Wellness" className="talk-doc-image" />
              <div className="talk-doc-badge">
                <strong></strong>
                <span></span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <div>
            <span className="eyebrow">How we can help</span>
            <h2>Nutrition care, made personal</h2>
          </div>
        </div>
        <div className="talk-doc-services">
          {SERVICES.map((s) => (
            <article key={s.title} className="card talk-doc-service">
              <div className="talk-doc-service-icon">
                <LeafIcon size={20} />
              </div>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section container">
        <div className="talk-doc-contact card">
          <div>
            <span className="eyebrow">Get in touch</span>
            <h2>Let&apos;s talk about your wellness</h2>
            <p className="muted">
              Have a question about nutrition, supplements, or a healthier routine? Reach out and we&apos;ll be happy to help.
            </p>
            <div className="talk-doc-contact-list">
              <p>
                <strong>Call / WhatsApp:</strong>{' '}
                <a href={`tel:+${WHATSAPP_NUMBER}`}>{WHATSAPP_DISPLAY}</a>
                {' · '}
                <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>
              </p>
              <p>
                <strong>Email:</strong> <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
              </p>
              {STORE.name && <p className="muted small">{STORE.name} — {STORE.tagline}</p>}
            </div>
          </div>
          <div>
            <p className="footer-social-label" style={{ marginTop: 0, color: 'var(--ink)' }}>Follow us</p>
            <div className="social-links talk-doc-socials">
              {SOCIALS.map(({ name, href, className, Icon }) => (
                <a key={name} href={href} target="_blank" rel="noopener noreferrer" aria-label={name} className={`social-link ${className}`}>
                  <Icon size={18} />
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
