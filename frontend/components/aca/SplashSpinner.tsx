// Exact replica of axiomglobal.com's #loader-wrapper .spinner — five white
// vertical bars (6px × 40px) that scale on Y with staggered delays for the
// SpinKit "stretchdelay" wave. Sampled from
// /wp-content/themes/axiomglobal/css/main.css.
export default function SplashSpinner() {
  // Negative delays so all five bars start mid-animation at different phases,
  // producing the continuous wave with no initial "all rest" frame.
  const delays = ["0s", "-1.1s", "-1.0s", "-0.9s", "-0.8s"];
  return (
    <div className="inline-flex items-center justify-center gap-[3px] h-10" aria-label="Loading" role="status">
      {delays.map((d, i) => (
        <span
          key={i}
          className="inline-block w-[6px] h-full bg-white"
          style={{
            animation: "ax-stretch-delay 1.2s ease-in-out infinite",
            animationDelay: d,
          }}
        />
      ))}
    </div>
  );
}
