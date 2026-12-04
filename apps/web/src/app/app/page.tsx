import { AppShell } from "@/components/AppShell";
import { VouchaDashboard } from "@/components/VouchaDashboard";

export default function AppHomePage() {
  return (
    <AppShell activePath="/app">
      <VouchaDashboard />
    </AppShell>
  );
}
