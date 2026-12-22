import "@fontsource-variable/dm-sans";
import "@fontsource/caveat/600.css";
import "katex/dist/katex.min.css";
import "./style.css";
import "./profile.css";
import { AccountProvider } from "./AccountState";
import { Shell } from "./shared";
export const metadata = {
  title: "MisconceptionAI | Find the first math misstep",
  description:
    "Check a student’s reasoning one step at a time and turn shared misconceptions into classroom warm-ups. Try the bilingual guided demo.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AccountProvider><Shell>{children}</Shell></AccountProvider>
      </body>
    </html>
  );
}
