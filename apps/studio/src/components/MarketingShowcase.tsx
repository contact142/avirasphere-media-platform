import { studioBrand } from "../config/branding";

export function MarketingShowcase() {
  return (
    <section className="marketing-showcase" aria-labelledby="marketing-showcase-title">
      <div className="marketing-showcase__copy">
        <p className="marketing-showcase__eyebrow">{studioBrand.fullName}</p>
        <h2 id="marketing-showcase-title">Turn every vehicle into an immersive showroom.</h2>
        <p>Build, publish, and manage 360° tours for vehicles, properties, and local businesses—then share the experience wherever your customers are.</p>
        <div className="marketing-showcase__audiences"><span>Automotive</span><span>Real estate</span><span>Local business</span></div>
        <a className="secondary-action" href={studioBrand.salesSheetUrl} target="_blank" rel="noreferrer">View the sales sheet</a>
      </div>
      <div className="marketing-showcase__visuals">
        <img className="marketing-showcase__hero" src={studioBrand.marketingBannerUrl} alt="A polished vehicle showroom and social campaign creative presented as an immersive 360-degree experience" />
      </div>
    </section>
  );
}
