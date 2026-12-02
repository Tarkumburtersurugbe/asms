import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as SecureStore from "expo-secure-store";

type Tab = "Home" | "Programmes" | "Applications" | "Profile";

type Farmer = {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  community: string;
  farmLocation: string;
  farmSize: number;
  farmingType: string;
  crops: string[];
};

type Application = {
  reference: string;
  farmerId: string;
  programme: string;
  submitted: string;
  stage: string;
};

type Programme = {
  name: string;
  category: string;
  period: string;
  applicants: number;
  status: string;
};

type Dashboard = {
  farmer: Farmer;
  applications: Application[];
  programmes: Programme[];
};

const defaultApiUrl =
  Platform.OS === "android" ? "http://10.0.2.2:3001" : "http://127.0.0.1:3001";
const apiUrl = process.env.EXPO_PUBLIC_ASMS_API_URL?.replace(/\/$/, "") || defaultApiUrl;
const tokenKey = "asms_mobile_session";

async function apiRequest<T>(path: string, token: string | null, options: RequestInit = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({ error: "The server returned an invalid response." }));
  if (!response.ok) throw new Error(body.error || "The request failed.");
  return body as T;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <MobileApp />
    </SafeAreaProvider>
  );
}

function MobileApp() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    SecureStore.getItemAsync(tokenKey)
      .then(setToken)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <SafeAreaView style={styles.loading} edges={["top", "bottom"]}>
        <ActivityIndicator color="#e7b44f" />
        <Text style={styles.loadingText}>Loading ASMS...</Text>
      </SafeAreaView>
    );
  }

  if (!token) {
    return <AccessScreen onSignedIn={async (nextToken) => {
      await SecureStore.setItemAsync(tokenKey, nextToken);
      setToken(nextToken);
    }} />;
  }

  return <FarmerApp token={token} onSignedOut={async () => {
    await SecureStore.deleteItemAsync(tokenKey);
    setToken(null);
  }} />;
}

function AccessScreen({ onSignedIn }: { onSignedIn: (token: string) => Promise<void> }) {
  const [mode, setMode] = useState<"sign-in" | "register">("sign-in");
  return mode === "sign-in"
    ? <SignIn onSignedIn={onSignedIn} onRegister={() => setMode("register")} />
    : <Register onSignedIn={onSignedIn} onSignIn={() => setMode("sign-in")} />;
}

function SignIn({ onSignedIn, onRegister }: { onSignedIn: (token: string) => Promise<void>; onRegister: () => void }) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError("");
    setBusy(true);
    try {
      const result = await apiRequest<{ token: string }>("/api/mobile/auth/login", null, {
        method: "POST",
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      await onSignedIn(result.token);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.access} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.accessScroll} keyboardShouldPersistTaps="handled">
        <Brand />
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>FARMER PORTAL</Text>
          <Text style={styles.heroTitle}>Your farm support, in one place.</Text>
          <Text style={styles.heroCopy}>Check programmes and track your subsidy applications.</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sign in</Text>
          <Text style={styles.label}>Email or Farmer ID</Text>
          <TextInput value={identifier} onChangeText={setIdentifier} style={styles.input} autoCapitalize="none" placeholder="you@example.com or ASMS-USH-000001" />
          <Text style={styles.label}>Password</Text>
          <TextInput value={password} onChangeText={setPassword} style={styles.input} secureTextEntry placeholder="Your password" />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]} onPress={submit} disabled={busy}>
            <Text style={styles.primaryButtonText}>{busy ? "Signing in..." : "Sign in"}</Text>
          </Pressable>
          <Pressable style={styles.linkButton} onPress={onRegister}>
            <Text style={styles.linkText}>Create a farmer profile</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Register({ onSignedIn, onSignIn }: { onSignedIn: (token: string) => Promise<void>; onSignIn: () => void }) {
  const [form, setForm] = useState({
    name: "", email: "", phone: "", community: "", farmLocation: "", farmSize: "",
    farmingType: "Crop farming", crops: "", password: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError("");
    if (form.password.length < 6 || form.password.length > 8) {
      setError("Choose a password between 6 and 8 characters.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiRequest<{ token: string }>("/api/mobile/auth/register", null, {
        method: "POST",
        body: JSON.stringify({
          ...form,
          email: form.email.trim().toLowerCase(),
          farmSize: Number(form.farmSize),
          crops: form.crops.split(",").map((crop) => crop.trim()).filter(Boolean),
        }),
      });
      await onSignedIn(result.token);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Registration failed.");
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof typeof form, label: string, options: { placeholder?: string; password?: boolean; email?: boolean } = {}) => (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={form[key]}
        onChangeText={(value) => setForm((current) => ({ ...current, [key]: value }))}
        style={styles.input}
        secureTextEntry={options.password}
        keyboardType={options.email ? "email-address" : "default"}
        autoCapitalize={options.email ? "none" : "sentences"}
        maxLength={options.password ? 8 : undefined}
        placeholder={options.placeholder}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.access} edges={["top", "bottom"]}>
      <ScrollView contentContainerStyle={styles.accessScroll} keyboardShouldPersistTaps="handled">
        <Brand />
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Create your farmer profile</Text>
          {field("name", "Full name", { placeholder: "Farmer name" })}
          {field("email", "Email address", { placeholder: "farmer@example.com", email: true })}
          {field("phone", "Phone number", { placeholder: "08000000000" })}
          {field("community", "Community", { placeholder: "Community" })}
          {field("farmLocation", "Farm location", { placeholder: "Farm location" })}
          {field("farmSize", "Farm size (hectares)", { placeholder: "1.5" })}
          {field("farmingType", "Farming type", { placeholder: "Crop farming" })}
          {field("crops", "Crops", { placeholder: "Maize, rice" })}
          {field("password", "Password (6 to 8 characters)", { password: true })}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]} onPress={submit} disabled={busy}>
            <Text style={styles.primaryButtonText}>{busy ? "Creating profile..." : "Create profile"}</Text>
          </Pressable>
          <Pressable style={styles.linkButton} onPress={onSignIn}>
            <Text style={styles.linkText}>I already have an account</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Brand() {
  return (
    <View style={styles.brand}>
      <View style={styles.brandMark}><Text style={styles.brandMarkText}>A</Text></View>
      <View>
        <Text style={styles.brandName}>ASMS</Text>
        <Text style={styles.brandCaption}>FARMER PORTAL · USHONGO</Text>
      </View>
    </View>
  );
}

function FarmerApp({ token, onSignedOut }: { token: string; onSignedOut: () => Promise<void> }) {
  const [tab, setTab] = useState<Tab>("Home");
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setDashboard(await apiRequest<Dashboard>("/api/farmer/dashboard", token));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load your dashboard.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [token]);

  const apply = async (programme: string) => {
    await apiRequest<{ application: Application }>("/api/farmer/applications", token, {
      method: "POST",
      body: JSON.stringify({ programme }),
    });
    await load();
  };

  if (loading && !dashboard) {
    return (
      <SafeAreaView style={styles.loading} edges={["top", "bottom"]}>
        <ActivityIndicator color="#e7b44f" />
        <Text style={styles.loadingText}>Loading your dashboard...</Text>
      </SafeAreaView>
    );
  }

  if (!dashboard) {
    return (
      <SafeAreaView style={styles.loading} edges={["top", "bottom"]}>
        <Text style={styles.error}>{error}</Text>
        <Pressable style={styles.primaryButton} onPress={() => void load()}>
          <Text style={styles.primaryButtonText}>Try again</Text>
        </Pressable>
        <Pressable style={styles.linkButton} onPress={() => void onSignedOut()}>
          <Text style={styles.linkText}>Sign out</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.app} edges={["top", "bottom"]}>
      <StatusBar style="dark" />
      <View style={styles.appHeader}>
        <Brand />
        <Pressable onPress={() => void onSignedOut()}><Text style={styles.signOut}>Sign out</Text></Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.appScroll}>
        {tab === "Home" && <HomeTab dashboard={dashboard} onNavigate={setTab} />}
        {tab === "Programmes" && <ProgrammesTab dashboard={dashboard} onApply={apply} />}
        {tab === "Applications" && <ApplicationsTab applications={dashboard.applications} />}
        {tab === "Profile" && <ProfileTab farmer={dashboard.farmer} />}
      </ScrollView>
      <View style={styles.tabBar}>
        {(["Home", "Programmes", "Applications", "Profile"] as Tab[]).map((item) => (
          <Pressable key={item} style={styles.tabButton} onPress={() => setTab(item)}>
            <Text style={[styles.tabText, tab === item && styles.tabTextActive]}>{item}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

function HomeTab({ dashboard, onNavigate }: { dashboard: Dashboard; onNavigate: (tab: Tab) => void }) {
  return (
    <View>
      <View style={styles.welcomeCard}>
        <Text style={styles.welcomeEyebrow}>GOOD DAY</Text>
        <Text style={styles.welcomeTitle}>Welcome, {dashboard.farmer.name.split(" ")[0]}</Text>
        <Text style={styles.welcomeText}>Farmer ID: {dashboard.farmer.id}</Text>
      </View>
      <View style={styles.metricRow}>
        <Metric title="Applications" value={String(dashboard.applications.length)} />
        <Metric title="Approved" value={String(dashboard.applications.filter((item) => item.stage === "Approved").length)} />
      </View>
      <SectionTitle title="Recent applications" action="View all" onPress={() => onNavigate("Applications")} />
      {dashboard.applications.length === 0
        ? <Text style={styles.emptyText}>You have not submitted an application yet.</Text>
        : dashboard.applications.slice(0, 3).map((application) => <ApplicationCard key={application.reference} application={application} />)}
      <SectionTitle title="Open programmes" action="View all" onPress={() => onNavigate("Programmes")} />
      {dashboard.programmes.filter((item) => item.status !== "Draft").slice(0, 2).map((programme) => (
        <View key={programme.name} style={styles.programmeCard}>
          <Text style={styles.programmeName}>{programme.name}</Text>
          <Text style={styles.programmeMeta}>{programme.category} · {programme.period}</Text>
        </View>
      ))}
    </View>
  );
}

function Metric({ title, value }: { title: string; value: string }) {
  return <View style={styles.metric}><Text style={styles.metricTitle}>{title}</Text><Text style={styles.metricValue}>{value}</Text></View>;
}

function SectionTitle({ title, action, onPress }: { title: string; action: string; onPress: () => void }) {
  return (
    <View style={styles.sectionTitle}>
      <Text style={styles.sectionTitleText}>{title}</Text>
      <Pressable onPress={onPress}><Text style={styles.sectionAction}>{action}</Text></Pressable>
    </View>
  );
}

function ApplicationsTab({ applications }: { applications: Application[] }) {
  return (
    <View>
      <Text style={styles.pageTitle}>My applications</Text>
      {applications.length === 0
        ? <Text style={styles.emptyText}>No applications submitted.</Text>
        : applications.map((application) => <ApplicationCard key={application.reference} application={application} />)}
    </View>
  );
}

function ApplicationCard({ application }: { application: Application }) {
  return (
    <View style={styles.applicationCard}>
      <View style={styles.applicationTop}>
        <Text style={styles.applicationName}>{application.programme}</Text>
        <View style={styles.statusPill}><Text style={styles.statusText}>{application.stage}</Text></View>
      </View>
      <Text style={styles.applicationMeta}>{application.reference} · {application.submitted}</Text>
    </View>
  );
}

function ProgrammesTab({ dashboard, onApply }: { dashboard: Dashboard; onApply: (programme: string) => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const apply = async (name: string) => {
    setBusy(name);
    setError("");
    try { await onApply(name); } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to submit your application.");
    } finally { setBusy(""); }
  };

  return (
    <View>
      <Text style={styles.pageTitle}>Support programmes</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {dashboard.programmes.filter((item) => item.status !== "Draft").map((programme) => {
        const alreadyApplied = dashboard.applications.some((application) => application.programme === programme.name);
        return (
          <View key={programme.name} style={styles.programmeCardLarge}>
            <Text style={styles.programmeName}>{programme.name}</Text>
            <Text style={styles.programmeMeta}>{programme.category}</Text>
            <Text style={styles.programmeMeta}>{programme.period}</Text>
            <Pressable
              style={({ pressed }) => [styles.applyButton, (alreadyApplied || busy === programme.name) && styles.applyButtonDisabled, pressed && styles.pressed]}
              disabled={alreadyApplied || busy === programme.name}
              onPress={() => void apply(programme.name)}
            >
              <Text style={styles.applyButtonText}>{alreadyApplied ? "Applied" : busy === programme.name ? "Submitting..." : "Apply"}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function ProfileTab({ farmer }: { farmer: Farmer }) {
  return (
    <View>
      <Text style={styles.pageTitle}>My farm</Text>
      <View style={styles.profileCard}>
        <InfoRow label="Farmer ID" value={farmer.id} />
        <InfoRow label="Name" value={farmer.name} />
        <InfoRow label="Email" value={farmer.email || "Not provided"} />
        <InfoRow label="Phone" value={farmer.phone} />
        <InfoRow label="Community" value={farmer.community} />
        <InfoRow label="Farm location" value={farmer.farmLocation} />
        <InfoRow label="Farm size" value={`${farmer.farmSize} hectares`} />
        <InfoRow label="Farming type" value={farmer.farmingType} />
        <InfoRow label="Crops" value={farmer.crops.join(", ")} />
      </View>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.infoRow}><Text style={styles.infoLabel}>{label}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, backgroundColor: "#123f2e", padding: 24 },
  loadingText: { color: "#dce8dc", fontSize: 14 },
  access: { flex: 1, backgroundColor: "#123f2e" },
  accessScroll: { minHeight: "100%", paddingHorizontal: 20, paddingTop: 18, paddingBottom: 32 },
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: { width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "#17613d" },
  brandMarkText: { color: "#fff", fontSize: 18, fontWeight: "800" },
  brandName: { color: "#fff", fontSize: 16, fontWeight: "800", letterSpacing: 1 },
  brandCaption: { color: "#b9cbbd", fontSize: 8, fontWeight: "700", letterSpacing: 0.8, marginTop: 3 },
  hero: { paddingVertical: 34 },
  eyebrow: { color: "#b9d0bd", fontSize: 10, fontWeight: "800", letterSpacing: 1.5 },
  heroTitle: { maxWidth: 340, marginTop: 10, color: "#fff", fontSize: 34, lineHeight: 40, fontWeight: "800" },
  heroCopy: { maxWidth: 330, marginTop: 10, color: "#cbdacf", fontSize: 14, lineHeight: 21 },
  card: { gap: 10, borderRadius: 16, backgroundColor: "#fff", padding: 18 },
  cardTitle: { marginBottom: 6, color: "#23352a", fontSize: 22, fontWeight: "800" },
  label: { marginTop: 4, color: "#536255", fontSize: 12, fontWeight: "700" },
  input: { height: 48, borderWidth: 1, borderColor: "#dfe6dc", borderRadius: 8, backgroundColor: "#fff", paddingHorizontal: 12, color: "#26372c", fontSize: 14 },
  error: { borderRadius: 8, backgroundColor: "#fbefed", color: "#a34a3d", padding: 10, fontSize: 12, lineHeight: 18 },
  primaryButton: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#17613d", marginTop: 4, paddingHorizontal: 16 },
  primaryButtonText: { color: "#fff", fontSize: 14, fontWeight: "800" },
  pressed: { opacity: 0.82 },
  linkButton: { minHeight: 42, alignItems: "center", justifyContent: "center" },
  linkText: { color: "#17613d", fontSize: 13, fontWeight: "700" },
  app: { flex: 1, backgroundColor: "#f7f8f3" },
  appHeader: { height: 68, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#e5e9df", backgroundColor: "#123f2e", paddingHorizontal: 16 },
  signOut: { color: "#dce8dc", fontSize: 12, fontWeight: "700" },
  appScroll: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 28 },
  welcomeCard: { borderRadius: 14, backgroundColor: "#17613d", padding: 18 },
  welcomeEyebrow: { color: "#b9d0bd", fontSize: 9, fontWeight: "800", letterSpacing: 1.2 },
  welcomeTitle: { marginTop: 7, color: "#fff", fontSize: 24, fontWeight: "800" },
  welcomeText: { marginTop: 8, color: "#d7e4d8", fontSize: 12 },
  metricRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  metric: { flex: 1, minHeight: 96, justifyContent: "center", borderWidth: 1, borderColor: "#e5e9df", borderRadius: 12, backgroundColor: "#fff", padding: 14 },
  metricTitle: { color: "#828d83", fontSize: 11 },
  metricValue: { marginTop: 6, color: "#26372c", fontSize: 26, fontWeight: "800" },
  sectionTitle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18, marginBottom: 8 },
  sectionTitleText: { color: "#26372c", fontSize: 16, fontWeight: "800" },
  sectionAction: { color: "#17613d", fontSize: 12, fontWeight: "700" },
  emptyText: { borderWidth: 1, borderColor: "#e5e9df", borderRadius: 10, backgroundColor: "#fff", color: "#828d83", padding: 16, fontSize: 13, lineHeight: 20 },
  applicationCard: { borderWidth: 1, borderColor: "#e5e9df", borderRadius: 10, backgroundColor: "#fff", marginBottom: 8, padding: 13 },
  applicationTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  applicationName: { flex: 1, color: "#26372c", fontSize: 13, fontWeight: "700" },
  applicationMeta: { marginTop: 8, color: "#929c92", fontSize: 11 },
  statusPill: { borderRadius: 12, backgroundColor: "#edf5eb", paddingHorizontal: 8, paddingVertical: 5 },
  statusText: { color: "#2f7548", fontSize: 9, fontWeight: "700" },
  programmeCard: { borderWidth: 1, borderColor: "#e5e9df", borderRadius: 10, backgroundColor: "#fff", marginBottom: 8, padding: 13 },
  programmeCardLarge: { borderWidth: 1, borderColor: "#e5e9df", borderRadius: 12, backgroundColor: "#fff", marginTop: 10, padding: 14 },
  programmeName: { color: "#26372c", fontSize: 14, lineHeight: 20, fontWeight: "800" },
  programmeMeta: { marginTop: 5, color: "#828d83", fontSize: 11 },
  applyButton: { height: 42, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: "#17613d", marginTop: 12 },
  applyButtonDisabled: { backgroundColor: "#e9ede8" },
  applyButtonText: { color: "#fff", fontSize: 12, fontWeight: "800" },
  pageTitle: { marginBottom: 12, color: "#26372c", fontSize: 24, fontWeight: "800" },
  profileCard: { borderWidth: 1, borderColor: "#e5e9df", borderRadius: 12, backgroundColor: "#fff", paddingHorizontal: 14 },
  infoRow: { borderBottomWidth: 1, borderBottomColor: "#edf0ea", paddingVertical: 13 },
  infoLabel: { color: "#929c92", fontSize: 10 },
  infoValue: { marginTop: 5, color: "#26372c", fontSize: 13, fontWeight: "700" },
  tabBar: { height: 70, flexDirection: "row", borderTopWidth: 1, borderTopColor: "#e5e9df", backgroundColor: "#fff" },
  tabButton: { flex: 1, alignItems: "center", justifyContent: "center" },
  tabText: { color: "#929c92", fontSize: 11, fontWeight: "700" },
  tabTextActive: { color: "#17613d" },
});
