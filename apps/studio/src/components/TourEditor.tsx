import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type DragEvent } from "react";
import { brandInitials, studioBrand } from "../config/branding";
import { getTour, listTourLeads, MediaApiError, publishTour, sceneAccept, sceneFileIssue, updateTour, uploadTourScene, type StudioSession, type TourHotspot, type TourLeadCapture, type TourLeadRecord, type TourRecord, type TourScene, type TourSceneKind, type TourUpdate, type TourView } from "../data/mediaApi";
import { GoogleStreetViewDialog } from "./GoogleStreetViewDialog";
import { Icon, type IconName } from "./Icon";
import { SceneMediaViewer } from "./SceneMediaViewer";
import { TourShareDialog } from "./TourShareDialog";

export interface TourEditorProps {
  readonly session: StudioSession;
  readonly tourId: string;
  readonly onBack: () => void;
  readonly onPreview: (tourId: string) => void;
}

const accessStorageKey = "avirasphere-studio-access";
const defaultLeadCapture: TourLeadCapture = { enabled: false, message: "To receive more information, enter your details below.", buttonLabel: "Request Information" };
const vehicleSceneNames = ["Exterior", "Driver Seat", "Dashboard", "Front Cabin", "Rear Cabin", "Cargo Area", "Engine Bay"] as const;
const editorApps: readonly { readonly id: string; readonly label: string; readonly description: string; readonly icon: IconName }[] = [
  { id: "floorplans", label: "Floor Plans", description: "Connect scene pins to a schematic or dollhouse.", icon: "grid" },
  { id: "publish", label: "Publish to", description: "Hosted, MLS, download, and Google outputs.", icon: "release" },
  { id: "tour-flash", label: "Tour Flash", description: "Create a fast guided presentation from tour media.", icon: "video" },
  { id: "ai-spin", label: "AI Spin Centering", description: "Choose the centered opening view for spin media.", icon: "car" },
  { id: "sidebar", label: "Sidebar Builder", description: "Plan navigation for a published experience.", icon: "menu" },
  { id: "anything", label: "Anything Button", description: "Add a deliberate external call to action.", icon: "plus" },
  { id: "white-label", label: "White Label", description: "Open branded and MLS-safe share controls.", icon: "link" },
  { id: "photo-video", label: "PhotoAI Video", description: "Video generation readiness for still media.", icon: "image" },
  { id: "ai-avatar", label: "AI Avatar", description: "Presenter generation readiness for this account.", icon: "spark" },
] as const;

interface FailedUpload {
  readonly file: File;
  readonly kind: TourSceneKind;
  readonly error: string;
  readonly retryable: boolean;
}

type EditorSection = "edit" | "apps" | "brand" | "leads" | "settings" | "team" | "ai";
const editorSectionTitles: Record<Exclude<EditorSection, "edit">, string> = {
  apps: "Apps",
  brand: "Brand Kit",
  leads: "Lead Gen",
  settings: "Settings",
  team: "Team",
  ai: "AI Spin Centering",
};

function newId(prefix: string): string {
  const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${id}`;
}

function updatePayload(tour: TourRecord): TourUpdate {
  return {
    title: tour.title,
    accent: tour.accent,
    autoRotate: tour.autoRotate,
    sceneRibbon: tour.sceneRibbon,
    leadCapture: tour.leadCapture ?? defaultLeadCapture,
    initialSceneId: tour.initialSceneId,
    scenes: tour.scenes.map(({ id, title, order, initialView, north, hotspots }) => ({ id, title, order, initialView, north, hotspots })),
  };
}

function ordered(scenes: readonly TourScene[]): readonly TourScene[] {
  return [...scenes].sort((left, right) => left.order - right.order);
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filenamePart(value: string): string {
  return value.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "tour";
}

export function TourEditor({ session, tourId, onBack, onPreview }: TourEditorProps) {
  const usesSso = session.mode === "oidc" && session.authenticated;
  const [tour, setTour] = useState<TourRecord | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedSceneId, setSelectedSceneId] = useState("");
  const [currentView, setCurrentView] = useState<TourView>({ yaw: 0, pitch: 0, fov: 72 });
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [notice, setNotice] = useState("");
  const [uploadKey, setUploadKey] = useState(() => window.sessionStorage.getItem(accessStorageKey) ?? "");
  const [accessOpen, setAccessOpen] = useState(() => !usesSso && (window.sessionStorage.getItem(accessStorageKey) ?? "").length < 24);
  const [uploadProgress, setUploadProgress] = useState<{ readonly current: number; readonly total: number } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUnbranded, setShareUnbranded] = useState(false);
  const [publishMenuOpen, setPublishMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorSection, setEditorSection] = useState<EditorSection>("edit");
  const [appQuery, setAppQuery] = useState("");
  const [appMessage, setAppMessage] = useState("");
  const [addSceneOpen, setAddSceneOpen] = useState(false);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState({ accent: "#6757e7", autoRotate: false, sceneRibbon: true });
  const [leadDraft, setLeadDraft] = useState<TourLeadCapture>(defaultLeadCapture);
  const [leads, setLeads] = useState<readonly TourLeadRecord[]>([]);
  const [leadLoadState, setLeadLoadState] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [hotspotKind, setHotspotKind] = useState<"link" | "info" | null>(null);
  const [hotspotLabel, setHotspotLabel] = useState("");
  const [hotspotDescription, setHotspotDescription] = useState("");
  const [hotspotActionUrl, setHotspotActionUrl] = useState("");
  const [hotspotStyle, setHotspotStyle] = useState<"white" | "black" | "accent" | "glass">("white");
  const [hotspotNewWindow, setHotspotNewWindow] = useState(true);
  const [useDestinationTitle, setUseDestinationTitle] = useState(true);
  const [targetSceneId, setTargetSceneId] = useState("");
  const [selectedHotspotId, setSelectedHotspotId] = useState("");
  const [sceneDialogOpen, setSceneDialogOpen] = useState(false);
  const [sceneTitle, setSceneTitle] = useState("");
  const [sceneIsStart, setSceneIsStart] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draggedSceneId, setDraggedSceneId] = useState("");
  const [sortMode, setSortMode] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameIndex, setRenameIndex] = useState(0);
  const [renameDrafts, setRenameDrafts] = useState<readonly string[]>([]);
  const [canvasMenu, setCanvasMenu] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const [failedUploads, setFailedUploads] = useState<readonly FailedUpload[]>([]);
  const editorCanvasRef = useRef<HTMLElement>(null);
  const saveQueueRef = useRef<Promise<TourRecord | null>>(Promise.resolve(null));
  const saveGenerationRef = useRef(0);
  const latestTourRef = useRef<TourRecord | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    saveQueueRef.current = Promise.resolve(null);
    saveGenerationRef.current = 0;
    latestTourRef.current = null;
    void getTour(tourId, controller.signal).then((record) => {
      setTour(record);
      latestTourRef.current = record;
      setDraftTitle(record.title);
      setLeadDraft({ ...(record.leadCapture ?? defaultLeadCapture), destinationEmail: record.leadCapture?.destinationEmail ?? session.principal?.email ?? "" });
      const initial = record.initialSceneId ?? ordered(record.scenes)[0]?.id ?? "";
      setSelectedSceneId(initial);
    }, () => setFailed(true));
    return () => controller.abort();
  }, [tourId]);

  useEffect(() => {
    if (editorSection !== "leads" || !tour || (!usesSso && uploadKey.length < 24)) return;
    const controller = new AbortController();
    setLeadLoadState("loading");
    void listTourLeads(tour.id, uploadKey, controller.signal).then((items) => {
      setLeads(items);
      setLeadLoadState("ready");
    }, () => setLeadLoadState("failed"));
    return () => controller.abort();
  }, [editorSection, tour?.id, uploadKey, usesSso]);

  const scenes = useMemo(() => ordered(tour?.scenes ?? []), [tour?.scenes]);
  const selectedScene = scenes.find((scene) => scene.id === selectedSceneId) ?? scenes[0] ?? null;
  const selectedHotspot = selectedScene?.hotspots.find((hotspot) => hotspot.id === selectedHotspotId) ?? null;
  const renameScene = scenes[renameIndex] ?? scenes[0] ?? null;

  useEffect(() => {
    if (!selectedScene) return;
    setSelectedSceneId(selectedScene.id);
    setCurrentView(selectedScene.initialView);
    setSelectedHotspotId("");
  }, [selectedScene?.id]);

  const persist = (next: TourRecord, message: string): Promise<TourRecord | null> => {
    if (!usesSso && uploadKey.length < 24) {
      setAccessOpen(true);
      return Promise.resolve(null);
    }
    const generation = ++saveGenerationRef.current;
    setTour(next);
    latestTourRef.current = next;
    setSaveState("saving");
    const request = saveQueueRef.current.catch(() => null).then(() => updateTour(next.id, updatePayload(next), uploadKey));
    saveQueueRef.current = request;
    void request.then((saved) => {
      if (generation !== saveGenerationRef.current) return;
      setTour(saved);
      latestTourRef.current = saved;
      setDraftTitle(saved.title);
      setSaveState("saved");
      setNotice(message);
    }, (error) => {
      if (generation !== saveGenerationRef.current) return;
      setSaveState("failed");
      setNotice(error instanceof MediaApiError ? error.message : "Changes could not be saved.");
    });
    return request;
  };

  const saveAccess = () => {
    if (uploadKey.length < 24) return;
    window.sessionStorage.setItem(accessStorageKey, uploadKey);
    setAccessOpen(false);
  };

  const uploadScenes = async (uploads: readonly { readonly file: File; readonly kind: TourSceneKind }[], rejected: readonly FailedUpload[] = []) => {
    if (!tour || uploads.length === 0 || uploadProgress) return;
    setUploadProgress({ current: 0, total: uploads.length });
    setFailedUploads([]);
    setNotice("");
    const failures: FailedUpload[] = [...rejected];
    try {
      await saveQueueRef.current;
      let next = latestTourRef.current ?? tour;
      let added = 0;
      for (let index = 0; index < uploads.length; index += 1) {
        const upload = uploads[index];
        try {
          next = await uploadTourScene(next.id, upload.file, uploadKey, undefined, upload.kind);
          latestTourRef.current = next;
          setTour(next);
          setDraftTitle(next.title);
          added += 1;
        } catch (error) {
          failures.push({ file: upload.file, kind: upload.kind, error: error instanceof MediaApiError ? error.message : "Scene upload failed.", retryable: true });
        }
        setUploadProgress({ current: index + 1, total: uploads.length });
      }
      const newest = ordered(next.scenes).at(-1);
      if (newest && added > 0) setSelectedSceneId(newest.id);
      setFailedUploads(failures);
      if (failures.length > 0) {
        const uploadedText = added ? `${added} ${added === 1 ? "scene" : "scenes"} added. ` : "";
        setNotice(`${uploadedText}${failures.length} ${failures.length === 1 ? "file needs" : "files need"} attention: ${failures[0].file.name} ${failures[0].error}`);
      } else {
        setNotice(`${added} ${added === 1 ? "scene" : "scenes"} added.`);
      }
    } catch (error) {
      const saveError = error instanceof MediaApiError ? error.message : "Pending tour changes could not be saved.";
      const queued = uploads.map(({ file, kind }) => ({ file, kind, error: saveError, retryable: true }));
      setFailedUploads([...rejected, ...queued]);
      setNotice(`${uploads.length} ${uploads.length === 1 ? "file is" : "files are"} waiting: ${saveError}`);
    } finally {
      setUploadProgress(null);
    }
  };

  const addSceneFiles = (event: ChangeEvent<HTMLInputElement>, kind: TourSceneKind) => {
    const incoming = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (incoming.length === 0 || !tour) return;
    if (!usesSso && uploadKey.length < 24) {
      setAccessOpen(true);
      return;
    }
    const rejected = incoming.flatMap((file) => {
      const issue = sceneFileIssue(file, kind);
      return issue ? [{ file, kind, error: issue, retryable: false }] : [];
    });
    const accepted = incoming.filter((file) => !sceneFileIssue(file, kind));
    if (accepted.length === 0) {
      setFailedUploads(rejected);
      setNotice(`${rejected[0]?.file.name ?? "The selected file"} ${rejected[0]?.error ?? "is not usable"}.`);
      return;
    }
    setAddSceneOpen(false);
    void uploadScenes(accepted.map((file) => ({ file, kind })), rejected);
  };

  const setOpeningView = () => {
    if (!tour || !selectedScene) return;
    const next: TourRecord = { ...tour, hasUnpublishedChanges: true, scenes: tour.scenes.map((scene) => scene.id === selectedScene.id ? { ...scene, initialView: currentView } : scene) };
    void persist(next, `Initial view saved for ${selectedScene.title}.`);
  };

  const setNorth = () => {
    if (!tour || !selectedScene) return;
    const next: TourRecord = { ...tour, hasUnpublishedChanges: true, scenes: tour.scenes.map((scene) => scene.id === selectedScene.id ? { ...scene, north: currentView.yaw } : scene) };
    void persist(next, `North point saved for ${selectedScene.title}.`);
  };

  const openHotspot = (kind: "link" | "info") => {
    if (!selectedScene) return;
    const target = scenes.find((scene) => scene.id !== selectedScene.id);
    setHotspotKind(kind);
    setHotspotLabel(kind === "link" ? target?.title ?? "Next scene" : "Information");
    setHotspotDescription("");
    setHotspotActionUrl("");
    setHotspotStyle("white");
    setHotspotNewWindow(true);
    setUseDestinationTitle(kind === "link");
    setTargetSceneId(target?.id ?? "");
  };

  const createHotspot = () => {
    if (!tour || !selectedScene || !hotspotKind || !hotspotLabel.trim()) return;
    const hotspot: TourHotspot = hotspotKind === "link"
      ? { id: newId("link"), kind: "link", label: hotspotLabel.trim(), yaw: currentView.yaw, pitch: currentView.pitch, targetSceneId }
      : {
          id: newId("info"),
          kind: "info",
          label: hotspotLabel.trim(),
          yaw: currentView.yaw,
          pitch: currentView.pitch,
          style: hotspotStyle,
          ...(hotspotDescription.trim() ? { description: hotspotDescription.trim() } : {}),
          ...(hotspotActionUrl.trim() ? { actionUrl: hotspotActionUrl.trim(), openInNewWindow: hotspotNewWindow } : {}),
        };
    let nextScenes = tour.scenes.map((scene) => scene.id === selectedScene.id ? { ...scene, hotspots: [...scene.hotspots, hotspot] } : scene);
    if (hotspot.kind === "link" && hotspot.targetSceneId) {
      const target = tour.scenes.find((scene) => scene.id === hotspot.targetSceneId);
      const alreadyLinksBack = target?.hotspots.some((candidate) => candidate.kind === "link" && candidate.targetSceneId === selectedScene.id);
      if (target && !alreadyLinksBack) {
        const reverse: TourHotspot = { id: newId("linkback"), kind: "link", label: selectedScene.title, yaw: target.initialView.yaw, pitch: target.initialView.pitch, targetSceneId: selectedScene.id };
        nextScenes = nextScenes.map((scene) => scene.id === target.id ? { ...scene, hotspots: [...scene.hotspots, reverse] } : scene);
      }
    }
    const next: TourRecord = { ...tour, hasUnpublishedChanges: true, scenes: nextScenes };
    setHotspotKind(null);
    void persist(next, hotspot.kind === "link" ? "Scene link and automatic linkback added." : "Infospot added at the current view.");
  };

  const deleteHotspot = () => {
    if (!tour || !selectedScene || !selectedHotspot) return;
    const next: TourRecord = { ...tour, hasUnpublishedChanges: true, scenes: tour.scenes.map((scene) => scene.id === selectedScene.id ? { ...scene, hotspots: scene.hotspots.filter((hotspot) => hotspot.id !== selectedHotspot.id) } : scene) };
    setSelectedHotspotId("");
    void persist(next, "Hotspot removed.");
  };

  const updateSelectedHotspot = (change: Partial<TourHotspot>) => {
    if (!tour || !selectedScene || !selectedHotspot) return;
    const next: TourRecord = { ...tour, hasUnpublishedChanges: true, scenes: tour.scenes.map((scene) => scene.id === selectedScene.id ? { ...scene, hotspots: scene.hotspots.map((hotspot) => hotspot.id === selectedHotspot.id ? { ...hotspot, ...change } : hotspot) } : scene) };
    void persist(next, "Hotspot updated.");
  };

  const renameHotspot = (label: string) => {
    if (!label.trim()) return;
    updateSelectedHotspot({ label: label.trim() });
  };

  const openSettings = () => {
    if (!tour) return;
    setSettingsDraft({ accent: tour.accent, autoRotate: tour.autoRotate, sceneRibbon: tour.sceneRibbon });
    setSettingsOpen(true);
  };

  const selectEditorSection = (section: EditorSection) => {
    if ((section === "brand" || section === "settings") && tour) setSettingsDraft({ accent: tour.accent, autoRotate: tour.autoRotate, sceneRibbon: tour.sceneRibbon });
    setEditorSection(section);
    setAppMessage("");
  };

  const applySettings = () => {
    if (!tour) return;
    setSettingsOpen(false);
    void persist({ ...tour, ...settingsDraft, hasUnpublishedChanges: true }, "Tour settings saved.");
  };

  const saveBrandKit = () => {
    if (!tour) return;
    void persist({ ...tour, ...settingsDraft, hasUnpublishedChanges: true }, "Brand Kit saved.");
  };

  const saveLeadCapture = () => {
    if (!tour) return;
    const destinationEmail = leadDraft.destinationEmail?.trim().toLowerCase() ?? "";
    if (leadDraft.enabled && !destinationEmail) {
      setSaveState("failed");
      setNotice("Enter the email that should receive lead notifications.");
      return;
    }
    const nextLeadCapture: TourLeadCapture = {
      enabled: leadDraft.enabled,
      ...(destinationEmail ? { destinationEmail } : {}),
      message: leadDraft.message.trim() || defaultLeadCapture.message,
      buttonLabel: leadDraft.buttonLabel.trim() || defaultLeadCapture.buttonLabel,
    };
    setLeadDraft(nextLeadCapture);
    void persist({ ...tour, leadCapture: nextLeadCapture, hasUnpublishedChanges: true }, leadDraft.enabled ? "Lead capture enabled." : "Lead capture disabled.");
  };

  const openEditorApp = (appId: string, label: string) => {
    if (appId === "publish") {
      setPublishMenuOpen(true);
      setAppMessage("Choose a live output from the Publish menu above.");
      return;
    }
    if (appId === "ai-spin") {
      setEditorSection("ai");
      return;
    }
    if (appId === "white-label") {
      setPublishMenuOpen(true);
      setAppMessage("Website, embed, and MLS-safe links are available from Publish.");
      return;
    }
    setAppMessage(`${label} is mapped in this Studio, but it is not enabled for this account yet.`);
  };

  const openSceneSettings = () => {
    if (!tour || !selectedScene) return;
    setSceneTitle(selectedScene.title);
    setSceneIsStart(tour.initialSceneId === selectedScene.id);
    setSceneDialogOpen(true);
  };

  const applySceneSettings = () => {
    if (!tour || !selectedScene || !sceneTitle.trim()) return;
    const next: TourRecord = {
      ...tour,
      initialSceneId: sceneIsStart ? selectedScene.id : tour.initialSceneId === selectedScene.id ? scenes.find((scene) => scene.id !== selectedScene.id)?.id ?? selectedScene.id : tour.initialSceneId,
      hasUnpublishedChanges: true,
      scenes: tour.scenes.map((scene) => scene.id === selectedScene.id ? { ...scene, title: sceneTitle.trim() } : scene),
    };
    setSceneDialogOpen(false);
    void persist(next, "Scene settings saved.");
  };

  const removeSelectedScene = () => {
    if (!tour || !selectedScene) return;
    const remaining = ordered(tour.scenes.filter((scene) => scene.id !== selectedScene.id)).map((scene, order) => ({ ...scene, order }));
    const next: TourRecord = { ...tour, hasUnpublishedChanges: true, initialSceneId: tour.initialSceneId === selectedScene.id ? remaining[0]?.id ?? null : tour.initialSceneId, scenes: remaining };
    setSceneDialogOpen(false);
    setSelectedSceneId(remaining[0]?.id ?? "");
    void persist(next, "Scene removed from the tour. Its source remains preserved.");
  };

  const moveScene = (sceneId: string, offset: number) => {
    if (!tour) return;
    const nextScenes = [...scenes];
    const index = nextScenes.findIndex((scene) => scene.id === sceneId);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= nextScenes.length) return;
    const [scene] = nextScenes.splice(index, 1);
    nextScenes.splice(target, 0, scene);
    void persist({ ...tour, hasUnpublishedChanges: true, scenes: nextScenes.map((candidate, order) => ({ ...candidate, order })) }, "Scene order saved.");
  };

  const dropScene = (event: DragEvent<HTMLElement>, targetSceneIdValue: string) => {
    event.preventDefault();
    if (!tour || !draggedSceneId || draggedSceneId === targetSceneIdValue) return;
    const nextScenes = [...scenes];
    const from = nextScenes.findIndex((scene) => scene.id === draggedSceneId);
    const to = nextScenes.findIndex((scene) => scene.id === targetSceneIdValue);
    if (from < 0 || to < 0) return;
    const [scene] = nextScenes.splice(from, 1);
    nextScenes.splice(to, 0, scene);
    setDraggedSceneId("");
    void persist({ ...tour, hasUnpublishedChanges: true, scenes: nextScenes.map((candidate, order) => ({ ...candidate, order })) }, "Scene order saved.");
  };

  const openFastRename = () => {
    if (scenes.length === 0) return;
    const currentIndex = scenes.findIndex((scene) => scene.id === selectedScene?.id);
    setRenameDrafts(scenes.map((scene) => scene.title));
    setRenameIndex(Math.max(0, currentIndex));
    setRenameOpen(true);
  };

  const updateRenameDraft = (value: string) => {
    setRenameDrafts((current) => current.map((title, index) => index === renameIndex ? value : title));
  };

  const saveFastRename = () => {
    const current = latestTourRef.current ?? tour;
    if (!current || renameDrafts.length !== scenes.length) return;
    const titlesById = new Map(scenes.map((scene, index) => [scene.id, renameDrafts[index]?.trim() || scene.title]));
    const changed = current.scenes.some((scene) => titlesById.get(scene.id) !== scene.title);
    setRenameOpen(false);
    if (!changed) return;
    void persist({
      ...current,
      hasUnpublishedChanges: true,
      scenes: current.scenes.map((scene) => ({ ...scene, title: titlesById.get(scene.id) ?? scene.title })),
    }, `${scenes.length} scene ${scenes.length === 1 ? "name" : "names"} saved.`);
  };

  const flushPendingChanges = async (): Promise<TourRecord | null> => {
    const current = latestTourRef.current;
    if (!current) return null;
    const title = draftTitle.trim();
    if (title && title !== current.title) {
      return persist({ ...current, title, hasUnpublishedChanges: true }, "Tour title saved.");
    }
    await saveQueueRef.current;
    return latestTourRef.current;
  };

  const preview = async () => {
    if (!tour || uploadProgress) return;
    try {
      if (usesSso || uploadKey.length >= 24) await flushPendingChanges();
      onPreview(tour.id);
    } catch (error) {
      setSaveState("failed");
      setNotice(error instanceof MediaApiError ? error.message : "Save the latest changes before previewing.");
    }
  };

  const publish = async (initialUnbranded = false) => {
    if (!tour) return;
    if (!usesSso && uploadKey.length < 24) {
      setAccessOpen(true);
      return;
    }
    setSaveState("saving");
    try {
      const current = await flushPendingChanges();
      if (!current) return;
      setSaveState("saving");
      const published = await publishTour(current.id, uploadKey);
      setTour(published);
      latestTourRef.current = published;
      setDraftTitle(published.title);
      setSaveState("saved");
      setNotice("Published revision is live and ready to share.");
      setShareUnbranded(initialUnbranded);
      setShareOpen(true);
    } catch (error) {
      setSaveState("failed");
      setNotice(error instanceof MediaApiError ? error.message : "The tour could not be published.");
    }
  };

  const openPublishedShare = (initialUnbranded: boolean) => {
    setPublishMenuOpen(false);
    if (!tour) return;
    if (tour.status === "published" && !tour.hasUnpublishedChanges) {
      setShareUnbranded(initialUnbranded);
      setShareOpen(true);
      return;
    }
    void publish(initialUnbranded);
  };

  const downloadTourBackup = () => {
    setPublishMenuOpen(false);
    if (!tour) return;
    downloadBlob(new Blob([JSON.stringify(tour, null, 2)], { type: "application/json" }), `${filenamePart(tour.title)}-tour-backup.json`);
    setNotice("Tour backup downloaded.");
  };

  const captureCurrentView = () => {
    setCanvasMenu(null);
    const canvas = editorCanvasRef.current?.querySelector("canvas");
    if (!canvas || typeof canvas.toBlob !== "function") {
      setNotice("This browser cannot capture the current view.");
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        setNotice("The current view could not be captured.");
        return;
      }
      downloadBlob(blob, `${filenamePart(selectedScene?.title ?? tour?.title ?? "tour")}-view.png`);
      setNotice("Current 2D view captured.");
    }, "image/png");
  };

  const downloadCurrentScene = async () => {
    setCanvasMenu(null);
    if (!selectedScene) return;
    try {
      const response = await fetch(selectedScene.previewUrl);
      if (!response.ok) throw new Error("Scene download failed");
      downloadBlob(await response.blob(), `${filenamePart(selectedScene.title)}-360.jpg`);
      setNotice("Current 360° scene downloaded.");
    } catch {
      setSaveState("failed");
      setNotice("The current 360° scene could not be downloaded.");
    }
  };

  if (!tour) {
    return <main className="studio-boundary" aria-live="polite"><span><Icon name={failed ? "warning" : "panorama"} /></span><h1>{failed ? "Tour unavailable" : "Opening Tour Studio"}</h1>{failed && <button type="button" className="secondary-action" onClick={onBack}>Back to My Tours</button>}</main>;
  }

  return (
    <main className="tour-editor" style={{ "--tour-accent": tour.accent } as CSSProperties}>
      <header className="editor-topbar">
        <div className="editor-brand">
          <span className="editor-brandmark" aria-hidden="true">A</span>
          <button type="button" className="editor-back" onClick={onBack}><Icon name="chevronLeft" /><span>Dashboard</span></button>
        </div>
        <div className="editor-title"><input value={draftTitle} maxLength={120} aria-label="Tour title" disabled={Boolean(uploadProgress)} onChange={(event) => setDraftTitle(event.currentTarget.value)} onBlur={() => { const current = latestTourRef.current; if (current && draftTitle.trim() && draftTitle.trim() !== current.title) void persist({ ...current, title: draftTitle.trim(), hasUnpublishedChanges: true }, "Tour title saved."); }} /><p><i data-status={tour.status} /> {tour.status === "published" ? tour.hasUnpublishedChanges ? "Published · unpublished changes" : "Published" : "Draft"} <span>·</span> {saveState === "saving" ? "Saving…" : saveState === "failed" ? "Save failed" : saveState === "saved" ? "Saved" : "Ready"}</p></div>
        <div className="editor-actions">
          <button type="button" className="editor-tour-flash" onClick={() => { setEditorSection("apps"); setAppMessage("Tour Flash is ready to evaluate this tour when the account app is enabled."); }}>New <span>⚡</span></button>
          <div className="publish-split" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPublishMenuOpen(false); }}>
            <button type="button" className="publish-action" disabled={tour.scenes.length === 0 || Boolean(uploadProgress)} onClick={() => void publish()}><Icon name="release" /> Publish</button>
            <button type="button" className="publish-more" aria-label="Publish options" aria-expanded={publishMenuOpen} disabled={tour.scenes.length === 0 || Boolean(uploadProgress)} onClick={() => setPublishMenuOpen((open) => !open)}><Icon name="chevronDown" /></button>
            {publishMenuOpen && <div className="publish-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setPublishMenuOpen(false); void publish(); }}><Icon name="release" /><span><strong>Publish hosted tour</strong><small>Save a live revision on this VPS</small></span></button>
              <button type="button" role="menuitem" onClick={() => openPublishedShare(false)}><Icon name="share" /><span><strong>Website & embed links</strong><small>Publish changes, then copy sharing code</small></span></button>
              <button type="button" role="menuitem" onClick={() => openPublishedShare(true)}><Icon name="lock" /><span><strong>MLS / unbranded link</strong><small>Open a clean listing-safe share link</small></span></button>
              <button type="button" role="menuitem" onClick={() => { setPublishMenuOpen(false); setEditorSection("apps"); setAppMessage("Tour Flash and video export are mapped, but this account does not have a video renderer enabled yet."); }}><Icon name="video" /><span><strong>Video tour</strong><small>Review video export readiness</small></span></button>
              <button type="button" role="menuitem" onClick={() => { setPublishMenuOpen(false); setGoogleOpen(true); }}><span className="publish-google-icon">G</span><span><strong>Google Street View</strong><small>Publish eligible panoramas to Google Maps</small></span></button>
              <button type="button" role="menuitem" onClick={downloadTourBackup}><Icon name="download" /><span><strong>Download</strong><small>Save the tour structure as a JSON backup</small></span></button>
            </div>}
          </div>
          <span className="editor-avatar" title={usesSso ? `${session.principal?.name} · ${session.principal?.accountId}` : studioBrand.fullName}>{usesSso ? (session.principal?.name || brandInitials()).split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() : brandInitials()}</span>
        </div>
      </header>

      <aside className="editor-sidebar" aria-label="Tour editor navigation">
        <nav className="editor-toolrail" aria-label="Tour sections">
          <button type="button" data-active={editorSection === "edit" || undefined} onClick={() => selectEditorSection("edit")}><Icon name="edit" /><span>Edit Tour</span></button>
          <button type="button" data-active={editorSection === "apps" || undefined} onClick={() => selectEditorSection("apps")}><Icon name="plus" /><span>Apps</span></button>
          <button type="button" data-active={editorSection === "brand" || undefined} onClick={() => selectEditorSection("brand")}><Icon name="spark" /><span>Brand Kit</span></button>
          <button type="button" data-active={editorSection === "leads" || undefined} onClick={() => selectEditorSection("leads")}><Icon name="info" /><span>Lead Gen</span></button>
          <button type="button" data-active={editorSection === "settings" || undefined} onClick={() => selectEditorSection("settings")}><Icon name="settings" /><span>Settings</span></button>
          <button type="button" data-active={editorSection === "team" || undefined} onClick={() => selectEditorSection("team")}><Icon name="share" /><span>Team</span></button>
          <button type="button" data-active={editorSection === "ai" || undefined} onClick={() => selectEditorSection("ai")}><Icon name="car" /><span>AI Spin Centering</span></button>
        </nav>

        {editorSection === "edit" ? <section className="editor-scene-panel" aria-label="Tour scenes">
          <header><div><small>Editing</small><strong>{selectedScene?.title ?? "No scenes yet"}</strong></div><span>{scenes.length}</span></header>
          <div className="scene-panel-actions">
            <button type="button" disabled={Boolean(uploadProgress)} onClick={() => setAddSceneOpen(true)}><Icon name="plus" /><span>Add Scenes</span></button>
            <button type="button" disabled={scenes.length === 0 || Boolean(uploadProgress)} onClick={openFastRename}><Icon name="edit" /><span>Fast Rename</span></button>
            <button type="button" aria-pressed={sortMode} disabled={scenes.length < 2 || Boolean(uploadProgress)} onClick={() => setSortMode((active) => !active)}><Icon name="refresh" /><span>Sort Scenes</span></button>
          </div>
          <div className="scene-ribbon__track" data-sort={sortMode || undefined}>
            {scenes.map((scene, index) => (
              <article key={scene.id} draggable={!uploadProgress} onDragStart={() => setDraggedSceneId(scene.id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => dropScene(event, scene.id)} data-selected={selectedScene?.id === scene.id || undefined}>
                <button type="button" className="scene-card" onClick={() => setSelectedSceneId(scene.id)} aria-pressed={selectedScene?.id === scene.id}><span><img src={scene.previewUrl} alt="" /><i>{index + 1}</i>{tour.initialSceneId === scene.id && <b>Start</b>}<em data-kind={scene.kind ?? "panorama"}>{scene.kind === "spin" ? "Spin" : scene.kind === "image" ? "2D" : "360"}</em></span><strong>{scene.title}</strong><small>{scene.hotspots.length} {scene.hotspots.length === 1 ? "hotspot" : "hotspots"}</small></button>
                <div><button type="button" aria-label={`Move ${scene.title} up`} disabled={index === 0} onClick={() => moveScene(scene.id, -1)}><Icon name="chevronUp" /></button><button type="button" aria-label={`Move ${scene.title} down`} disabled={index === scenes.length - 1} onClick={() => moveScene(scene.id, 1)}><Icon name="chevronDown" /></button></div>
              </article>
            ))}
            <button type="button" className="scene-card scene-card--add" disabled={Boolean(uploadProgress)} onClick={() => setAddSceneOpen(true)}><span><Icon name="plus" /></span><strong>Add Scenes</strong><small>360 · Spin · 2D</small></button>
          </div>
        </section> : <section className="editor-section-panel" aria-label={`${editorSectionTitles[editorSection]} panel`}>
          <header><div><small>Tour tools</small><h2>{editorSectionTitles[editorSection]}</h2></div><button type="button" aria-label="Return to Edit Tour" onClick={() => selectEditorSection("edit")}><Icon name="close" /></button></header>

          {editorSection === "apps" && <div className="editor-apps-panel">
            <label><Icon name="search" /><input type="search" value={appQuery} placeholder="Search apps" aria-label="Search apps" onChange={(event) => setAppQuery(event.currentTarget.value)} /></label>
            <div>{editorApps.filter((app) => app.label.toLowerCase().includes(appQuery.trim().toLowerCase())).map((app) => <button type="button" key={app.id} onClick={() => openEditorApp(app.id, app.label)}><span><Icon name={app.icon} /></span><span><strong>{app.label}</strong><small>{app.description}</small></span><Icon name="chevronRight" /></button>)}</div>
          </div>}

          {editorSection === "brand" && <div className="editor-control-form">
            <p>Set the live viewer's core visual controls. Changes save to this tour.</p>
            <label>Accent color<span className="color-field"><input type="color" value={settingsDraft.accent} onChange={(event) => setSettingsDraft((current) => ({ ...current, accent: event.currentTarget.value }))} /><code>{settingsDraft.accent}</code></span></label>
            <label className="switch-row"><span><strong>Auto rotate</strong><small>Move the published view when idle</small></span><input type="checkbox" checked={settingsDraft.autoRotate} onChange={(event) => setSettingsDraft((current) => ({ ...current, autoRotate: event.currentTarget.checked }))} /></label>
            <label className="switch-row"><span><strong>Scene ribbon</strong><small>Show scene-to-scene navigation</small></span><input type="checkbox" checked={settingsDraft.sceneRibbon} onChange={(event) => setSettingsDraft((current) => ({ ...current, sceneRibbon: event.currentTarget.checked }))} /></label>
            <button type="button" className="editor-panel-primary" onClick={saveBrandKit}><Icon name="check" /> Save Brand Kit</button>
          </div>}

          {editorSection === "leads" && <div className="editor-control-form editor-lead-panel">
            <label className="switch-row"><span><strong>Enable Lead Capture</strong><small>Show a request-information button in the published viewer</small></span><input type="checkbox" checked={leadDraft.enabled} onChange={(event) => { const enabled = event.currentTarget.checked; setLeadDraft((current) => ({ ...current, enabled })); }} /></label>
            <label>Where should lead notifications go?<input type="email" value={leadDraft.destinationEmail ?? ""} placeholder={session.principal?.email || "leads@example.com"} onChange={(event) => { const destinationEmail = event.currentTarget.value; setLeadDraft((current) => ({ ...current, destinationEmail })); }} /></label>
            <label>Viewer message<textarea rows={3} maxLength={240} value={leadDraft.message} onChange={(event) => { const message = event.currentTarget.value; setLeadDraft((current) => ({ ...current, message })); }} /></label>
            <label>Request button label<input maxLength={60} value={leadDraft.buttonLabel} onChange={(event) => { const buttonLabel = event.currentTarget.value; setLeadDraft((current) => ({ ...current, buttonLabel })); }} /></label>
            <button type="button" className="editor-panel-primary" disabled={leadDraft.enabled && !leadDraft.destinationEmail?.trim()} onClick={saveLeadCapture}><Icon name="check" /> Save Lead Capture</button>
            <section className="captured-leads" aria-labelledby="captured-leads-title"><header><div><small>Captured Leads</small><h3 id="captured-leads-title">{leads.length} {leads.length === 1 ? "request" : "requests"}</h3></div>{leadLoadState === "loading" && <span className="spinner" />}</header>{leadLoadState === "failed" ? <p>Lead records could not be loaded.</p> : leads.length === 0 ? <p>No viewers have requested information from this tour yet.</p> : <ul>{leads.slice(0, 20).map((lead) => <li key={lead.id}><span>{lead.name.slice(0, 1).toUpperCase()}</span><div><strong>{lead.name}</strong><a href={`mailto:${lead.email}`}>{lead.email}</a><small>{new Date(lead.createdAt).toLocaleString()} · {lead.deliveryStatus.replaceAll("_", " ")}</small></div></li>)}</ul>}</section>
          </div>}

          {editorSection === "settings" && <div className="editor-control-form editor-control-actions"><p>Use the same tour and navigation controls without leaving the editor.</p><button type="button" onClick={openSettings}><Icon name="settings" /><span><strong>Viewer settings</strong><small>Accent, motion, and scene ribbon</small></span><Icon name="chevronRight" /></button><button type="button" disabled={!selectedScene} onClick={setOpeningView}><Icon name="eye" /><span><strong>Set Initial View</strong><small>Use the current camera position</small></span><Icon name="chevronRight" /></button><button type="button" disabled={!selectedScene || (selectedScene.kind ?? "panorama") !== "panorama"} onClick={setNorth}><Icon name="compass" /><span><strong>Set north point</strong><small>Align the compass to this view</small></span><Icon name="chevronRight" /></button></div>}

          {editorSection === "team" && <div className="editor-control-form editor-team-panel"><p>Tour access follows the current Business Center account.</p><article><span>{usesSso ? (session.principal?.name || brandInitials()).slice(0, 1).toUpperCase() : brandInitials().slice(0, 1)}</span><div><strong>{usesSso ? session.principal?.name || "Business Center" : studioBrand.fullName}</strong><small>{usesSso ? "Account member" : "Private access"}</small></div><i>Active</i></article><button type="button" disabled={tour.scenes.length === 0} onClick={() => { if (tour.status === "published" && !tour.hasUnpublishedChanges) { setShareUnbranded(false); setShareOpen(true); } else { setPublishMenuOpen(true); setAppMessage("Publish the latest revision before sharing with the team."); } }}><Icon name="share" /> Share tour</button></div>}

          {editorSection === "ai" && <div className="editor-control-form editor-control-status"><span><Icon name="car" /></span><h3>AI Spin Centering</h3><p>{selectedScene?.kind === "spin" ? "Use the current spin position as the centered opening view." : "Select a vehicle or product spin scene to enable centering."}</p><button type="button" disabled={selectedScene?.kind !== "spin"} onClick={setOpeningView}><Icon name="check" /> Use current view as center</button></div>}

          {appMessage && <p className="editor-panel-message" role="status"><Icon name="info" /> {appMessage}</p>}
        </section>}
      </aside>

      <section ref={editorCanvasRef} className="editor-canvas" aria-label="Tour editor canvas" onClick={() => setCanvasMenu(null)} onContextMenu={(event) => { event.preventDefault(); const bounds = event.currentTarget.getBoundingClientRect(); setCanvasMenu({ x: Math.max(8, Math.min(event.clientX - bounds.left, bounds.width - 230)), y: Math.max(8, Math.min(event.clientY - bounds.top, bounds.height - 126)) }); }}>
        {selectedScene ? (
          <>
            <SceneMediaViewer key={selectedScene.id} scene={selectedScene} autoRotate={false} onViewChange={setCurrentView} onHotspotSelect={(hotspot) => setSelectedHotspotId(hotspot.id)} showHint={false} />
            <div className="scene-hud"><span>Scene {scenes.findIndex((scene) => scene.id === selectedScene.id) + 1} of {scenes.length}</span><button type="button" onClick={openSceneSettings}>{selectedScene.title} <Icon name="settings" /></button></div>
            {(selectedScene.kind ?? "panorama") === "panorama" && <button type="button" className="compass-control" title="Set north point" onClick={setNorth}><span style={{ transform: `rotate(${selectedScene.north - currentView.yaw}deg)` }}>N</span><small>Set north</small></button>}
            {(selectedScene.kind ?? "panorama") === "panorama" && <span className="editor-zoom-level" aria-label={`Zoom level ${Math.round(72 / currentView.fov * 100)} percent`}>{Math.round(72 / currentView.fov * 100)}%</span>}
          </>
        ) : (
          <div className="editor-empty"><span><Icon name="panorama" /></span><h1>Add your first scene</h1><p>Upload a true Insta360 panorama, a vehicle walkaround video, or a 2D image.</p><button type="button" className="publish-action" disabled={Boolean(uploadProgress)} onClick={() => setAddSceneOpen(true)}><Icon name="plus" /> Add Scene</button></div>
        )}

        {selectedHotspot && (
          <aside className="hotspot-inspector" aria-label="Hotspot settings">
            <header><span><Icon name={selectedHotspot.kind === "link" ? "link" : "info"} /></span><div><small>{selectedHotspot.kind === "link" ? "Scene link" : "Infospot"}</small><strong>Hotspot settings</strong></div><button type="button" aria-label="Close hotspot settings" onClick={() => setSelectedHotspotId("")}><Icon name="close" /></button></header>
            <label>Label<input key={`${selectedHotspot.id}-label`} defaultValue={selectedHotspot.label} maxLength={80} onBlur={(event) => renameHotspot(event.currentTarget.value)} /></label>
            {selectedHotspot.kind === "link" ? <p>Opens <strong>{scenes.find((scene) => scene.id === selectedHotspot.targetSceneId)?.title ?? "linked scene"}</strong></p> : <>
              <label>Description<textarea key={`${selectedHotspot.id}-description`} rows={3} maxLength={500} defaultValue={selectedHotspot.description ?? ""} onBlur={(event) => updateSelectedHotspot({ description: event.currentTarget.value.trim() })} /></label>
              <label>Link <small>Optional</small><input key={`${selectedHotspot.id}-url`} type="url" placeholder="https://" defaultValue={selectedHotspot.actionUrl ?? ""} onBlur={(event) => updateSelectedHotspot({ actionUrl: event.currentTarget.value.trim(), openInNewWindow: selectedHotspot.openInNewWindow !== false })} /></label>
              <label className="inspector-switch"><input type="checkbox" checked={selectedHotspot.openInNewWindow !== false} onChange={(event) => updateSelectedHotspot({ openInNewWindow: event.currentTarget.checked })} /> Open link in a new window</label>
              <div className="hotspot-style-picker"><small>Infospot style</small><div>{(["white", "black", "accent", "glass"] as const).map((style) => <button type="button" key={style} data-style={style} aria-pressed={(selectedHotspot.style ?? "white") === style} onClick={() => updateSelectedHotspot({ style })}><i />{style}</button>)}</div></div>
            </>}
            <button type="button" className="danger-action" onClick={deleteHotspot}><Icon name="trash" /> Delete hotspot</button>
          </aside>
        )}

        <nav className="editor-floating-tools" aria-label="Tour editing tools">
          <button type="button" disabled={Boolean(uploadProgress) || !selectedScene} onClick={() => openHotspot("info")}><Icon name="info" /><span>Add Infospot</span></button>
          <button type="button" disabled={Boolean(uploadProgress) || !selectedScene || scenes.length < 2} onClick={() => openHotspot("link")}><Icon name="link" /><span>Link Hotspot</span></button>
          <button type="button" disabled={Boolean(uploadProgress) || !selectedScene} onClick={setOpeningView}><Icon name="eye" /><span>Set Initial View</span></button>
          <button type="button" disabled={tour.scenes.length === 0 || Boolean(uploadProgress)} onClick={() => void preview()}><Icon name="external" /><span>Preview</span></button>
        </nav>

        {canvasMenu && <div className="canvas-context-menu" role="menu" style={{ left: canvasMenu.x, top: canvasMenu.y }} onClick={(event) => event.stopPropagation()}><button type="button" role="menuitem" onClick={captureCurrentView}><Icon name="camera" /><span><strong>Capture current view</strong><small>Download a 2D PNG screenshot</small></span></button><button type="button" role="menuitem" onClick={() => void downloadCurrentScene()}><Icon name="panorama" /><span><strong>Download 360° scene</strong><small>Save the equirectangular image</small></span></button></div>}

        {notice && <p className="editor-notice" data-error={saveState === "failed" || failedUploads.length > 0 || undefined}><Icon name={saveState === "failed" || failedUploads.length > 0 ? "warning" : "check"} /><span>{notice}</span>{failedUploads.some((failure) => failure.retryable) && <button type="button" className="notice-action" disabled={Boolean(uploadProgress)} onClick={() => void uploadScenes(failedUploads.filter((failure) => failure.retryable).map(({ file, kind }) => ({ file, kind })))}>Retry failed</button>}<button type="button" aria-label="Dismiss notice" onClick={() => { setNotice(""); setFailedUploads([]); }}><Icon name="close" /></button></p>}
        {uploadProgress && <div className="editor-upload" role="status"><span className="spinner" /><strong>Processing scene {Math.min(uploadProgress.current + 1, uploadProgress.total)} of {uploadProgress.total}</strong><small>Preserving the source and creating viewer-ready media</small></div>}
      </section>

      {addSceneOpen && <div className="dialog-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setAddSceneOpen(false)}><section className="add-scene-dialog" role="dialog" aria-modal="true" aria-labelledby="add-scene-title">
        <header><div><span><Icon name="plus" /></span><div><small>Scene library</small><h2 id="add-scene-title">Add a scene</h2></div></div><button type="button" className="round-button" aria-label="Close add scene" onClick={() => setAddSceneOpen(false)}><Icon name="close" /></button></header>
        <p>Choose how this media should behave in the tour. Vehicle walkaround videos are converted into real drag-to-rotate frame sequences on the VPS.</p>
        <div className="add-scene-options">
          <label><input className="sr-only" type="file" accept={sceneAccept("panorama")} multiple onChange={(event) => addSceneFiles(event, "panorama")} /><span><Icon name="panorama" /></span><strong>360° panorama</strong><small>Stitched 2:1 Insta360 JPEG</small><em>Choose photos</em></label>
          <label><input className="sr-only" type="file" accept={sceneAccept("spin")} onChange={(event) => addSceneFiles(event, "spin")} /><span><Icon name="car" /></span><strong>Vehicle spin</strong><small>MP4 or MOV walkaround · 500 MB max</small><em>Choose video</em></label>
          <label><input className="sr-only" type="file" accept={sceneAccept("image")} multiple onChange={(event) => addSceneFiles(event, "image")} /><span><Icon name="image" /></span><strong>2D image</strong><small>JPEG or PNG supporting scene</small><em>Choose images</em></label>
        </div>
      </section></div>}

      {accessOpen && !usesSso && <div className="dialog-scrim" role="presentation"><section className="access-dialog" role="dialog" aria-modal="true" aria-labelledby="editor-access-title"><button type="button" className="round-button" aria-label="Back to tours" onClick={onBack}><Icon name="close" /></button><span><Icon name="lock" /></span><h2 id="editor-access-title">Unlock Tour Studio</h2><p>Enter the VPS Studio password to upload and save tour changes.</p><label>Password<input autoFocus type="password" value={uploadKey} onChange={(event) => setUploadKey(event.currentTarget.value)} /></label><button type="button" className="primary-action" disabled={uploadKey.length < 24} onClick={saveAccess}>Open Studio</button></section></div>}

      {settingsOpen && <div className="dialog-scrim" role="presentation"><section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title"><header><div><span><Icon name="settings" /></span><div><small>Tour design</small><h2 id="settings-title">Viewer settings</h2></div></div><button type="button" className="round-button" aria-label="Close settings" onClick={() => setSettingsOpen(false)}><Icon name="close" /></button></header><div><label>Accent color<span className="color-field"><input type="color" value={settingsDraft.accent} onChange={(event) => setSettingsDraft((current) => ({ ...current, accent: event.currentTarget.value }))} /><code>{settingsDraft.accent}</code></span></label><label className="switch-row"><span><strong>Auto rotate</strong><small>Gently move the published view when idle</small></span><input type="checkbox" checked={settingsDraft.autoRotate} onChange={(event) => setSettingsDraft((current) => ({ ...current, autoRotate: event.currentTarget.checked }))} /></label><label className="switch-row"><span><strong>Scene ribbon</strong><small>Let viewers jump directly between scenes</small></span><input type="checkbox" checked={settingsDraft.sceneRibbon} onChange={(event) => setSettingsDraft((current) => ({ ...current, sceneRibbon: event.currentTarget.checked }))} /></label></div><footer><button type="button" className="secondary-action" onClick={() => setSettingsOpen(false)}>Cancel</button><button type="button" className="primary-action" onClick={applySettings}>Save settings</button></footer></section></div>}

      {hotspotKind && <div className="dialog-scrim" role="presentation"><section className="hotspot-dialog" role="dialog" aria-modal="true" aria-labelledby="hotspot-title">
        <header><span><Icon name={hotspotKind === "link" ? "link" : "info"} /></span><div><small>Add to {selectedScene?.title}</small><h2 id="hotspot-title">{hotspotKind === "link" ? "Link Hotspot" : "Infospot"}</h2></div><button type="button" className="round-button" aria-label="Close hotspot dialog" onClick={() => setHotspotKind(null)}><Icon name="close" /></button></header>
        <div>
          <p className="placement-note"><Icon name="compass" /> The hotspot will be placed at the center of your current view.</p>
          <label>Label<input autoFocus value={hotspotLabel} maxLength={80} onChange={(event) => { setHotspotLabel(event.currentTarget.value); if (hotspotKind === "link") setUseDestinationTitle(false); }} /></label>
          {hotspotKind === "link" ? <>
            <label>Target scene<select value={targetSceneId} onChange={(event) => { const id = event.currentTarget.value; setTargetSceneId(id); if (useDestinationTitle) setHotspotLabel(scenes.find((scene) => scene.id === id)?.title ?? "Next scene"); }}>{scenes.filter((scene) => scene.id !== selectedScene?.id).map((scene) => <option key={scene.id} value={scene.id}>{scene.title}</option>)}</select></label>
            <label className="switch-row compact-switch"><span><strong>Use destination title</strong><small>Keep hotspot names in sync with the selected scene</small></span><input type="checkbox" checked={useDestinationTitle} onChange={(event) => { setUseDestinationTitle(event.currentTarget.checked); if (event.currentTarget.checked) setHotspotLabel(scenes.find((scene) => scene.id === targetSceneId)?.title ?? "Next scene"); }} /></label>
          </> : <>
            <label>Description <small>Optional</small><textarea rows={3} maxLength={500} value={hotspotDescription} onChange={(event) => setHotspotDescription(event.currentTarget.value)} /></label>
            <label>Hyperlink <small>Optional</small><input type="url" placeholder="https://" value={hotspotActionUrl} onChange={(event) => setHotspotActionUrl(event.currentTarget.value)} /></label>
            <label className="switch-row compact-switch"><span><strong>Open in new window</strong><small>Keep the virtual tour open behind the link</small></span><input type="checkbox" checked={hotspotNewWindow} onChange={(event) => setHotspotNewWindow(event.currentTarget.checked)} /></label>
            <div className="hotspot-style-picker"><small>Infospot style</small><div>{(["white", "black", "accent", "glass"] as const).map((style) => <button type="button" key={style} data-style={style} aria-pressed={hotspotStyle === style} onClick={() => setHotspotStyle(style)}><i />{style}</button>)}</div></div>
          </>}
        </div>
        <footer><button type="button" className="secondary-action" onClick={() => setHotspotKind(null)}>Cancel</button><button type="button" className="primary-action" disabled={!hotspotLabel.trim() || (hotspotKind === "link" && !targetSceneId)} onClick={createHotspot}>Add {hotspotKind === "link" ? "link" : "infospot"}</button></footer>
      </section></div>}

      {sceneDialogOpen && <div className="dialog-scrim" role="presentation"><section className="settings-dialog scene-dialog" role="dialog" aria-modal="true" aria-labelledby="scene-title"><header><div><span><Icon name="panorama" /></span><div><small>Scene {scenes.findIndex((scene) => scene.id === selectedScene?.id) + 1}</small><h2 id="scene-title">Scene settings</h2></div></div><button type="button" className="round-button" aria-label="Close scene settings" onClick={() => setSceneDialogOpen(false)}><Icon name="close" /></button></header><div><label>Scene name<input autoFocus value={sceneTitle} maxLength={100} onChange={(event) => setSceneTitle(event.currentTarget.value)} /></label><label className="switch-row"><span><strong>Start scene</strong><small>Open this scene first in the published tour</small></span><input type="checkbox" checked={sceneIsStart} onChange={(event) => setSceneIsStart(event.currentTarget.checked)} /></label><p className="scene-source-note"><Icon name="shield" /> Removing a scene from the tour does not delete its preserved source image.</p></div><footer><button type="button" className="danger-action" onClick={removeSelectedScene}><Icon name="trash" /> Remove scene</button><span /><button type="button" className="secondary-action" onClick={() => setSceneDialogOpen(false)}>Cancel</button><button type="button" className="primary-action" disabled={!sceneTitle.trim()} onClick={applySceneSettings}>Save scene</button></footer></section></div>}
      {renameOpen && renameScene && <div className="dialog-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setRenameOpen(false)}><section className="fast-rename-dialog" role="dialog" aria-modal="true" aria-labelledby="fast-rename-title"><header><div><span><Icon name="edit" /></span><div><small>Scene titles</small><h2 id="fast-rename-title">Fast Rename</h2></div></div><button type="button" className="round-button" aria-label="Close Fast Rename" onClick={() => setRenameOpen(false)}><Icon name="close" /></button></header><div className="fast-rename-preview"><img src={renameScene.previewUrl} alt="" /><span>Scene {renameIndex + 1} of {scenes.length}</span><strong>{renameDrafts[renameIndex] || renameScene.title}</strong></div><div className="fast-rename-body"><div><small>Quick vehicle names</small><div className="rename-chips">{vehicleSceneNames.slice(0, 5).map((name) => <button key={name} type="button" onClick={() => updateRenameDraft(name)}>{name}</button>)}</div></div><label htmlFor="fast-rename-input">Scene name<input id="fast-rename-input" autoFocus value={renameDrafts[renameIndex] ?? ""} maxLength={100} onChange={(event) => updateRenameDraft(event.currentTarget.value)} /></label><div><small>Vehicle details</small><div className="rename-suggestions">{vehicleSceneNames.slice(5).map((name) => <button key={name} type="button" onClick={() => updateRenameDraft(name)}><Icon name="panorama" />{name}<Icon name="chevronRight" /></button>)}</div></div></div><footer><button type="button" className="secondary-action" disabled={renameIndex === 0} onClick={() => setRenameIndex((index) => Math.max(0, index - 1))}><Icon name="chevronLeft" /> Previous</button><button type="button" className="secondary-action" disabled={renameIndex === scenes.length - 1} onClick={() => setRenameIndex((index) => Math.min(scenes.length - 1, index + 1))}>Skip / Next <Icon name="chevronRight" /></button><span /><button type="button" className="primary-action" onClick={saveFastRename}><Icon name="check" /> Save all names</button></footer></section></div>}
      {shareOpen && <TourShareDialog tour={tour} initialUnbranded={shareUnbranded} onClose={() => setShareOpen(false)} />}
      {googleOpen && <GoogleStreetViewDialog tour={tour} uploadKey={uploadKey} onTourChange={(updated) => { setTour(updated); latestTourRef.current = updated; setDraftTitle(updated.title); }} onClose={() => setGoogleOpen(false)} />}
    </main>
  );
}
