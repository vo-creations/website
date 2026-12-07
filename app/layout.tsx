import type { Metadata } from "next";
import Script from "next/script";
import { Instrument_Serif, Inter, Inter_Tight, JetBrains_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import VeilBackground from "@/components/VeilBackground";
import Cursor from "@/components/Cursor";
import IntroOverlay from "@/components/IntroOverlay";
import { CONTACT_EMAILS } from "@/lib/site";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  weight: ["200", "300", "400", "500", "600", "700"],
  // The hero LCP is the poster. Preloading every weight made Lighthouse
  // queue that image behind the font files. See docs/DECISIONS.md
  // (topic: homepage-impact-2026-11).
  preload: false,
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500"],
  preload: false,
});

const interTight = Inter_Tight({
  subsets: ["latin"],
  variable: "--font-inter-tight",
  weight: ["500", "600", "700", "800"],
  preload: false,
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  variable: "--font-instrument",
  weight: "400",
  style: ["normal", "italic"],
  preload: false,
});

const SITE_DESCRIPTION =
  "Organic UGC for AI and consumer apps: 1B+ views since Jan 2026, 1,000+ trained creators. We guarantee your target CPM, then optimize for installs and lower CAC.";

export const metadata: Metadata = {
  title: {
    default: "Vo Creations: In-House UGC Team for AI & Consumer Apps",
    template: "%s | Vo Creations",
  },
  description: SITE_DESCRIPTION,
  metadataBase: new URL("https://vocreations.com"),
  alternates: {
    canonical: "https://vocreations.com/",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/icon.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-icon.png",
  },
  openGraph: {
    title: "Vo Creations: In-House UGC Team for AI & Consumer Apps",
    description: SITE_DESCRIPTION,
    url: "https://vocreations.com/",
    siteName: "Vo Creations",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Vo Creations: make them remember.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    site: "@VoCreationsUGC",
    title: "Vo Creations: In-House UGC Team for AI & Consumer Apps",
    description: SITE_DESCRIPTION,
    images: ["/og-image.png"],
  },
};

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": "https://vocreations.com/#organization",
  name: "Vo Creations",
  url: "https://vocreations.com/",
  foundingDate: "2026",
  address: {
    "@type": "PostalAddress",
    addressLocality: "New York",
  },
  logo: "https://vocreations.com/brand/vo-mark.png",
  description:
    "UGC agency that trains its own creators in-house. Talking-head storytelling for AI startups and consumer apps. Results: Krea, 130M+ views in 12 weeks, under $3 CPM. Liftoff, 174M+ views in 90 days, $0.82 CPM, 50 creators. Higgsfield, 72M+ views in 35 days, about $0.96 CPM, 45 creators. fomo, 3M+ users up from 625K in June, under $4 CPM. CookSAT, $968K ARR from organic UGC, 55M views, 32 creators tracked, Feb–Sep 2026.",
  founder: [
    {
      "@type": "Person",
      name: "Thienvu Vo",
      jobTitle: "Co-Founder",
      url: "https://x.com/itsthienvuvo",
      address: { "@type": "PostalAddress", addressLocality: "New York", addressRegion: "NY" },
    },
    {
      "@type": "Person",
      name: "Daniel Yun",
      jobTitle: "Co-Founder",
      url: "https://www.linkedin.com/in/danielyun27",
      sameAs: ["https://www.linkedin.com/in/danielyun27"],
      address: { "@type": "PostalAddress", addressLocality: "Los Angeles", addressRegion: "CA" },
    },
  ],
  // Brand profiles only. Personal IG/TikTok/YouTube stay out.
  // Daniel confirmed the brand Instagram on 2026-10-26. See DECISIONS
  // topic: brand-profiles-2026-10.
  sameAs: [
    "https://x.com/VoCreationsUGC",
    "https://www.linkedin.com/company/vocreations/",
    "https://www.instagram.com/vo.creations/",
  ],
  contactPoint: CONTACT_EMAILS.map((email) => ({
    "@type": "ContactPoint",
    email,
    contactType: "customer support",
    url: `mailto:${email}`,
  })),
  knowsAbout: [
    "User-Generated Content",
    "UGC Agency",
    "TikTok Marketing",
    "Creator Training",
    "Talking-Head UGC",
    "UGC for Startups",
  ],
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Vo Creations",
  url: "https://vocreations.com/",
  publisher: { "@id": "https://vocreations.com/#organization" },
};

const serviceJsonLd = {
  "@context": "https://schema.org",
  "@type": "Service",
  name: "In-house UGC program",
  serviceType: "UGC content",
  provider: { "@id": "https://vocreations.com/#organization" },
  areaServed: "US",
  description:
    "Organic UGC for AI startups and consumer apps, made by creators trained in-house. Talking-head videos across TikTok, Instagram, YouTube, Facebook, and Snapchat. Results: Krea, 130M+ views in 12 weeks, under $3 CPM. Liftoff, 174M+ views in 90 days, $0.82 CPM. Higgsfield, 72M+ views in 35 days, about $0.96 CPM. fomo, 3M+ users, under $4 CPM. CookSAT, $968K ARR from organic UGC and 55M views.",
  offers: {
    "@type": "Offer",
    priceCurrency: "USD",
    // DECISION 2026-10: starting-at price uses UnitPriceSpecification minPrice only, no flat price — see docs/DECISIONS.md
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      minPrice: "50000",
      priceCurrency: "USD",
      unitText: "MONTH",
      referenceQuantity: {
        "@type": "QuantitativeValue",
        value: 1,
        unitCode: "MON",
      },
    },
    description:
      "Campaigns start at $50K+/month, all-inclusive: trained creators, scripts, posting, creator bonuses, and daily Slack reporting. We guarantee your target CPM, then optimize every video for installs and lower CAC, not just views. CPM means cost per 1,000 organic views. Videos under 1,000 views do not count toward your CPM. Paid media, the ad spend, is outside the fee and billed on top. 90-day minimum, then month to month. No refunds after launch.",
    url: "https://vocreations.com/#faq",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;document.documentElement.classList.add("js-motion");}catch(e){}})();`,
          }}
        />
        {/* DECISION 2026-12: a hash must see the finished headline before the
            browser's native scroll. See docs/DECISIONS.md (topic: hero-typing-2026-12). */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var hash=location.hash;if(!hash||hash.length<2)return;var path=location.pathname||"/";if(path.length>1&&path.charAt(path.length-1)==="/")path=path.slice(0,-1);if(path!=="/")return;var root=document.documentElement;root.classList.add("hero-type-instant");root.setAttribute("data-intro","done");window.__voIntro="done";sessionStorage.setItem("vo-intro","1");}catch(e){}})();`,
          }}
        />
        {/* DECISION 2026-11: homepage intro is gated before paint.
            The overlay fade ends at 1900ms. The 2400ms timeout is the
            backstop after that fade, and a seek past 1900ms does not replay it.
            See docs/DECISIONS.md (topic: homepage-intro-2026-11). */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var path=location.pathname||"/";if(path.length>1&&path.charAt(path.length-1)==="/")path=path.slice(0,-1);if(path!=="/")return;if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;var key="vo-intro";if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,"1");var root=document.documentElement;var started=performance.now();window.__voIntro="play";root.setAttribute("data-intro","play");var dismiss=function(){if(window.__voIntro==="done")return;window.__voIntro="done";root.setAttribute("data-intro","done");};window.addEventListener("pointerdown",dismiss,true);window.addEventListener("keydown",dismiss,true);window.addEventListener("wheel",dismiss,{capture:true,passive:true});window.addEventListener("touchmove",dismiss,{capture:true,passive:true});window.addEventListener("scroll",function(){if(window.scrollY>0)dismiss();},{capture:true,passive:true});document.addEventListener("animationend",function(event){var t=event.target;if(t&&t.id==="intro-overlay")dismiss();},true);window.setTimeout(dismiss,2400);var restoring=false;var obs=new MutationObserver(function(){if(restoring||window.__voIntro!=="play")return;if(root.getAttribute("data-intro")==="play")return;restoring=true;var elapsed=performance.now()-started;if(elapsed>=1900){dismiss();}else{root.style.setProperty("--intro-seek","-"+Math.round(elapsed)+"ms");root.setAttribute("data-intro","play");}restoring=false;});obs.observe(root,{attributes:true,attributeFilter:["data-intro"]});}catch(e){}})();`,
          }}
        />
        <style
          dangerouslySetInnerHTML={{
            __html: `.intro-overlay{display:none}html[data-intro="play"] .intro-overlay{display:flex;position:fixed;inset:0;z-index:70;align-items:center;justify-content:center;background:#0B0D12;pointer-events:none}html[data-intro="done"] .intro-overlay{display:none!important;animation:none!important}@media (prefers-reduced-motion: reduce){.intro-overlay{display:none!important;animation:none!important}}html.hero-type-instant .hero-type-ghost{visibility:visible!important}html.hero-type-instant .hero-type-live,html.hero-type-instant .hero-caret{display:none!important}html.hero-type-instant .hlead,html.hero-type-instant .hb,html.hero-type-instant .hsub,html.hero-type-instant .hcta,html.hero-type-instant .hero-proof,html.hero-type-instant .hst,html.hero-type-instant #results{opacity:1!important;visibility:visible!important;pointer-events:auto!important}html.hero-type-instant .hero-shell{border-bottom-color:rgba(255,255,255,.12)!important}`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(organizationJsonLd),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(websiteJsonLd),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(serviceJsonLd),
          }}
        />
      </head>
      <body className={`${inter.variable} ${interTight.variable} ${instrumentSerif.variable} ${jetbrains.variable} relative font-sans bg-bg text-text antialiased overflow-x-hidden`}>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <IntroOverlay />
        {/* DECISION 2026-11: lazyOnload keeps gtag off the LCP path. Tracking still runs after load. */}
        <Script src="https://www.googletagmanager.com/gtag/js?id=G-1TESF8060F" strategy="lazyOnload" />
        <Script id="ga-gtag" strategy="lazyOnload">
          {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','G-1TESF8060F');`}
        </Script>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
        >
          {/* Silver silk. The sheet drifts in CSS. Grain stays still.
              See docs/DECISIONS.md (topic: silk-drift-2026-11). */}
          <VeilBackground />
          <div className="film-grain absolute inset-0" />
        </div>
        {children}
        <Cursor />
        <Analytics />
      </body>
    </html>
  );
}
