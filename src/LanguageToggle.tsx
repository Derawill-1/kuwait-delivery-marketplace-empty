import { M3Button } from './components/ui/M3Components';

type Language = "en" | "ar";

export default function LanguageToggle({
  language,
  onChange,
}: {
  language: Language;
  onChange: (language: Language) => void;
}) {
  return (
    <div className="rabta-language-toggle" role="group" aria-label="Choose language">
      <M3Button
        type="button"
        aria-label="English"
        aria-pressed={language === "en"}
        className={language === "en" ? "active" : ""}
        onClick={() => onChange("en")}
      >
        EN
      </M3Button>
      <M3Button
        type="button"
        aria-label="Arabic"
        aria-pressed={language === "ar"}
        className={language === "ar" ? "active" : ""}
        onClick={() => onChange("ar")}
      >
        AR
      </M3Button>
    </div>
  );
}
