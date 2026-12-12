import { redirect } from "next/navigation";

// Cutroom has no landing page: open the projects list (the sample project is created there on first visit).
export default function Home() {
	redirect("/projects");
}
