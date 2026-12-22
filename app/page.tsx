import { redirect } from "next/navigation";
import Landing from "./Landing";

export default async function Home({ searchParams }: PageProps<"/">) {
  const { judge } = await searchParams;
  if ((Array.isArray(judge) ? judge[0] : judge) === "1") redirect("/workspace?judge=1");
  return <Landing />;
}
