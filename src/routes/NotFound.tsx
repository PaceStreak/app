import { Link } from "react-router";
import { Empty } from "../components/ui";
import { Compass } from "../components/phosphor";
import { t } from "../lib/i18n";

export default function NotFound() {
  return (
    <div className="pt-16">
      <Empty icon={<Compass size={26} />} title={t("app.notFound.title")} body={t("app.notFound.body")} action={<Link to="/" className="btn btn-primary">{t("app.notFound.back")}</Link>} />
    </div>
  );
}
