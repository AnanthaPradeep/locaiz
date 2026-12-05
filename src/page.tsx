import { useLocale } from "./i18n";
import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";

export function Page({
  title,
  translateTitle=false,
  label,
  intro,
  customHeading = false,
  children,
}: {
  title: string;
  translateTitle?: boolean;
  label?: string;
  intro?: string;
  customHeading?: boolean;
  children: ReactNode;
}) {
  const {t}=useLocale();
  useEffect(() => {
    if (!customHeading) return;
    const previous = document.title;
    document.title = title + " | LOCAIZ";
    return () => { document.title = previous; };
  }, [customHeading, title]);
  return (
    <main className="wrap page">
      {!customHeading && <div className="page-heading">
        {label && <span className="eyebrow">{label}</span>}
        <h1>{translateTitle?t(title):title}</h1>
        {intro && <p>{intro}</p>}
      </div>}
      {children}
    </main>
  );
}

export function Missing() {
  return (
    <Page title="Page not found">
      <Link className="button" to="/">
        Return to LOCAIZ
      </Link>
    </Page>
  );
}
