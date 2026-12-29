import Script from "next/script";

const measurementID = process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID;

// Loads Google's tag directly instead of using firebase/analytics, which ignores our
// measurement ID and uses the one from Firebase's remote config, even if that is missing.
export default function GoogleAnalytics() {
  if (!measurementID) return null;

  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${measurementID}`} />
      <Script id="google-analytics">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${measurementID}');
        `}
      </Script>
    </>
  );
}
