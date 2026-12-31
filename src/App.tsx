import { languageLocale, storedLanguage } from "./engine/i18n.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ElementType, FormEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import DateField from "./features/DateField";
import SelectField from "./features/SelectField";
import { STUDYFLOW_LOGO } from "./assets/logo";
import { ConfirmHost, alertDialog, confirmDialog } from "./features/ConfirmDialog";
import { defaultDueDateKey } from "./engine/date-picker.js";
import { FocusTranslator, TranslatorPage } from "./features/Translator";
import { FocusAmbience, MyMusicSettings } from "./features/AmbiencePlayer";
import { AppTour } from "./features/AppTour";
import { shouldShowTour } from "./engine/app-tour.js";
import { THEMES, isLightTheme, normalizeTheme, toggledTheme } from "./engine/themes.js";
import { greetingLine, dashboardBannerLine, goalLine, emptyTasksLine, plannerLine, planReadyLine, focusLine, firstName, normalizeDisplayName } from "./engine/personalization.js";
import { AVATAR_ACCEPT } from "./engine/profile-avatar.js";
import { fileToAvatarDataUrl } from "./lib/profile-avatar";
import { assertBackupFileSize, isEncryptedBackup } from "./engine/backup-compat.js";
import { applySettingValue } from "./engine/settings.js";
import { applyLanguage } from "./engine/i18n.js";
import { decryptBackup, encryptBackup } from "./lib/backup-crypto";
import { UpdatesSettings, BackupSettings } from "./features/BackupSettings";
import { MOBILE_PRIMARY_IDS, MOBILE_LABELS, filterTasksByRange, groupTasksForMobile, pickUpNext, plannerDateStrip, plannerBlockKind, PLANNER_KIND_LABELS } from "./engine/mobile-ui.js";
import type { TaskRange } from "./engine/mobile-ui.js";
import {
  Activity, AlarmClock, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, Maximize2, Minimize2,
  Check, CheckCircle2, ChevronDown, Circle, Clock3,
  GraduationCap, GripHorizontal, Languages, LayoutDashboard, Leaf, LifeBuoy, ListChecks, MessageSquare, Moon, MoreHorizontal, Pencil, PictureInPicture2, Plus, Settings2,
  Pause, Play, Sparkles, Sun, Target, Flag, Trash2, TrendingUp, TrendingDown, ArrowUp, ArrowDown, Minus, Flame, Trophy, X, Zap, UserRound, PanelLeft,
} from "lucide-react";
import {
  applyGeneratedBlocks, convertBrainDumpItemToTask, createDemoData, deleteSubject, deleteTask, getAnalytics, getStudyRhythmData,
  exportWorkspace, getSettings, initializeDatabase, listBlocks, listBrainDumpItems, listExams, listExamTopics, listFocusSessions, restoreWorkspace,
  listLectures, listSubjects, listTasks, listSubtasks, deleteSubtask, resolveBrainDumpItem, saveBrainDumpItem, saveResumePoint, saveExam, saveFocusSession, saveLecture,
  saveSubject, saveTask, saveExamTopic, saveSubtask, setSetting, setTaskStatus, toggleExamTopic, toggleSubtask, saveStudyDayMarker, deleteStudyDayMarker,
} from "./lib/db";
import { buildAvailability, generateStudyPlan, generateStudyWeek } from "./engine/scheduler.js";
import { exportBackupToFile, exportEncryptedBackupToFile, maybeWriteDailyAutoBackup, writeAutoBackup } from "./lib/backup";
import { applyPreferredSessionMinutes, buildAutoRestartedFocusState, checkpointFocusState, elapsedFocusSeconds, ensureFocusSessionId, focusPrimaryAction, isFocusSessionComplete, pausedFocusReplacementConfirmation, focusSessionUnchanged, recoverFocusState, planAutoRestart, autoRestartCountdownRemaining, FOCUS_DURATION_PRESETS, isPresetDurationMinutes, validateCustomDurationMinutes } from "./engine/focus.js";
import { flowtimeBreakSuggestionMinutes } from "./engine/flowtime.js";
import { buildFocusNotificationPayload, decideFocusNotificationAction } from "./engine/focus-notification.js";
import { listenFocusNotificationActions, syncFocusNotification, takePendingFocusNotificationActions } from "./lib/focus-notification";
import { autoFocusTaskId, groupFocusTasks, nextFocusTaskId } from "./engine/focus-tasks.js";
import { recommendEnergyTasks } from "./engine/energy.js";
import type { EnergyLevel, EnergyRecommendation } from "./engine/energy.js";
import { recommendRescueAction } from "./engine/rescue.js";
import type { RescueAction, RescueRecommendation } from "./engine/rescue.js";
import { buildMissedWorkReplan } from "./engine/replan.js";
import type { MissedWorkReplan } from "./engine/replan.js";
import { calculateStudyRhythm } from "./engine/streaks.js";
import type { StudyRhythmResult } from "./engine/streaks.js";
import { playTimerAlert } from "./engine/timer-alert.js";
import { clampWidgetPos, parseWidgetPos, toggleMiniWidgets, miniTimerToggleAction, parseMiniSize, resizeMiniSize, miniSizeStorageKey, MINI_SIZE_PRESETS } from "./engine/mini-widgets.js";
import { bestDay, buildHeatmap, buildInsights, examCountdowns, longestStreak, subjectBalance, weeklyComparison } from "./engine/insights.js";
import { daysUntil, formatDate, formatDuration, formatTime, localDateKey, formatClock } from "./lib/format";
import type { BrainDumpItem, Exam, ExamTopic, FocusSession, Lecture, PlannedBlock, ScheduleProposal, Settings, Subject, Subtask, Task } from "./lib/types";

const NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, group: "Daily" },
  { id: "focus", label: "Focus room", icon: Target, group: "Daily" },
  { id: "translator", label: "Translator", icon: Languages, group: "Daily" },
  { id: "planner", label: "Study planner", icon: Sparkles, group: "Planning" },
  { id: "tasks", label: "My tasks", icon: ListChecks, group: "Planning" },
  { id: "calendar", label: "Calendar", icon: CalendarDays, group: "Planning" },
  { id: "subjects", label: "Subjects", icon: BookOpen, group: "Academic" },
  { id: "exams", label: "Exams & deadlines", icon: GraduationCap, group: "Academic" },
  { id: "statistics", label: "Statistics", icon: TrendingUp, group: "Academic" },
];
type Page = typeof NAV[number]["id"] | "settings";
/* Mobile bottom bar: Home/Focus/Translator/Planner/Tasks (engine/mobile-ui);
   Calendar/Exams/Statistics/Subjects/Profile/Settings/App tour -> More sheet. */
type Modal = "task" | "subject" | "exam" | "lecture" | "topic" | null;
type FocusState = { taskId: string; mode: string; targetSeconds: number; elapsedSeconds: number; running: boolean; startedAt: number | null; firstStartedAt: number | null; sessionId: string | null; needsRecovery?: boolean; recoveryGapSeconds?: number };
type AutoRestartCountdown = { sessionKey: string | number; deadlineMs: number; completedAtMs: number; secondsLeft: number };
const defaultSettings: Settings = { theme: "deep-tide", daily_goal_minutes: 180, preferred_session_minutes: 45, short_break_minutes: 10, long_break_minutes: 20, available_days: [1,2,3,4,5,6], availability_start: "16:00", availability_end: "22:00", display_name: "", profile_avatar: "", language: "en" };

function readDailyEnergyLevel(date: string): EnergyLevel {
  try {
    const saved = localStorage.getItem("studyflow-energy-" + date);
    if (saved === "high" || saved === "medium" || saved === "low") return saved;
  } catch { /* Keep the default when local storage is unavailable. */ }
  return "medium";
}

function readFocus(): FocusState | null {
  try {
    const raw = localStorage.getItem("studyflow-focus");
    if (!raw) return null;
    const recovered=recoverFocusState(JSON.parse(raw) as FocusState) as FocusState | null;
    // Legacy persisted state may predate sessionId: a begun session gets a
    // stable id here, and the persistence effect writes it back to storage.
    return recovered?ensureFocusSessionId(recovered,()=>crypto.randomUUID()):null;
  } catch { return null; }
}
function dateAfter(date:string,days:number):string{const value=new Date(`${date}T12:00:00`);value.setDate(value.getDate()+days);return localDateKey(value);}
function titleFor(page: Page): string { return page === "settings" ? "Settings" : NAV.find(item=>item.id===page)?.label || "Dashboard"; }

// Focus management for modal surfaces (More sheet, generic Modal):
// focus moves inside on open, Tab is trapped (including recapturing focus
// that escaped), Escape closes, and focus returns to the opener on close
// when it is still in the document.
function useDialogFocus(open:boolean,onClose:()=>void){
  const containerRef=useRef<HTMLDivElement|null>(null);
  const onCloseRef=useRef(onClose);onCloseRef.current=onClose;
  useEffect(()=>{
    if(!open)return;
    const container=containerRef.current;
    const returnFocus=container&&!container.contains(document.activeElement)?document.activeElement as HTMLElement|null:null;
    const focusable=()=>container?Array.from(container.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')).filter(el=>el.offsetParent!==null):[];
    const items=focusable();
    (items.find(el=>/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))||items[0]||container)?.focus();
    const onKey=(event:KeyboardEvent)=>{
      if((event.target as HTMLElement).closest?.(".select-field-panel,.date-picker-popover"))return;
      if(event.key==="Escape"){event.preventDefault();onCloseRef.current();return;}
      if(event.key!=="Tab"||!container)return;
      const items=focusable();
      if(!items.length){event.preventDefault();container.focus();return;}
      const first=items[0],last=items[items.length-1];
      if(!container.contains(document.activeElement)){event.preventDefault();(event.shiftKey?last:first).focus();}
      else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    };
    const onFocusIn=(event:FocusEvent)=>{
      if((event.target as HTMLElement).closest?.(".select-field-panel,.date-picker-popover"))return;
      if(container&&!container.contains(event.target as Node))(focusable()[0]||container).focus();
    };
    document.addEventListener("keydown",onKey,true);
    document.addEventListener("focusin",onFocusIn,true);
    return()=>{
      document.removeEventListener("keydown",onKey,true);
      document.removeEventListener("focusin",onFocusIn,true);
      if(returnFocus&&returnFocus.isConnected&&typeof returnFocus.focus==="function")returnFocus.focus();
    };
  },[open]);
  return containerRef;
}

export default function App() {
  const [page,setPage]=useState<Page>("dashboard");
  const [sidebarCollapsed,setSidebarCollapsed]=useState(()=>{try{return localStorage.getItem("studyflow-sidebar-collapsed")==="1";}catch{return false;}});
  const toggleSidebar=()=>setSidebarCollapsed(value=>{try{localStorage.setItem("studyflow-sidebar-collapsed",value?"0":"1");}catch{}return !value;});
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [subjects,setSubjects]=useState<Subject[]>([]);
  const [tasks,setTasks]=useState<Task[]>([]);
  const [subtasks,setSubtasks]=useState<Subtask[]>([]);
  const [exams,setExams]=useState<Exam[]>([]);
  const [examTopics,setExamTopics]=useState<Record<string,ExamTopic[]>>({});
  const [selectedExamId,setSelectedExamId]=useState("");
  const [blocks,setBlocks]=useState<PlannedBlock[]>([]);
  const [lectures,setLectures]=useState<Lecture[]>([]);
  const [sessions,setSessions]=useState<FocusSession[]>([]);
  const [brainDumpItems,setBrainDumpItems]=useState<BrainDumpItem[]>([]);
  const [analytics,setAnalytics]=useState<Awaited<ReturnType<typeof getAnalytics>>|null>(null);
  const [studyRhythmData,setStudyRhythmData]=useState<Awaited<ReturnType<typeof getStudyRhythmData>>>({studyDays:[],markers:[]});
  const [settings,setSettings]=useState<Settings>(defaultSettings);
  const [energyLevel,setEnergyLevel]=useState<EnergyLevel>(()=>readDailyEnergyLevel(localDateKey()));
  const [energyDate,setEnergyDate]=useState(()=>localDateKey());
  const [rescueRecommendation,setRescueRecommendation]=useState<RescueRecommendation|null>(null);
  const [replanPreview,setReplanPreview]=useState<MissedWorkReplan|null>(null);
  const [modal,setModal]=useState<Modal>(null);
  const [selectedTask,setSelectedTask]=useState<Task|null>(null);
  const [proposal,setProposal]=useState<ScheduleProposal[]>([]);
  const [proposalNote,setProposalNote]=useState("");
  const [focus,setFocus]=useState<FocusState>(()=>readFocus()||{taskId:"",mode:"pomodoro",targetSeconds:25*60,elapsedSeconds:0,running:false,startedAt:null,firstStartedAt:null,sessionId:null});
  const [now,setNow]=useState(Date.now());
  const todayKey=localDateKey(new Date(now));
  const energyClockMinute=Math.floor(now/60000);
  const [focusMinimal,setFocusMinimal]=useState(false);
  const [breakSuggestion,setBreakSuggestion]=useState<{minutes:number;elapsedSeconds:number}|null>(null);
  const timerAudioRef=useRef<AudioContext|null>(null);
  const alertedFocusSessionRef=useRef<string|number|null>(null);
  const finishInFlightRef=useRef(false);
  const focusTaskExplicitRef=useRef((()=>{try{return localStorage.getItem("studyflow-focus-task-explicit")==="1";}catch{return false;}})());
  const setFocusTaskExplicit=(v:boolean)=>{focusTaskExplicitRef.current=v;try{localStorage.setItem("studyflow-focus-task-explicit",v?"1":"0");}catch{}};
  const applyInFlightRef=useRef(false);
  const [applyingPlan,setApplyingPlan]=useState(false);
  const focusRef=useRef(focus); focusRef.current=focus;
  const focusElapsedRef=useRef(0);
  const miniTimerVersionRef=useRef(0);
  const autoRestartHandledRef=useRef<string|number|null>(null);
  const [autoRestartFocus,setAutoRestartFocus]=useState(()=>{try{return localStorage.getItem("studyflow-focus-auto-restart")==="1";}catch{return false;}});
  // Pending auto-restart: the completed session stays paused (unsaved)
  // during the countdown so Cancel leaves it for a manual Finish.
  const [autoRestartCountdown,setAutoRestartCountdown]=useState<AutoRestartCountdown|null>(null);
  const autoRestartCountdownRef=useRef<AutoRestartCountdown|null>(null);
  function cancelAutoRestartCountdown(){if(autoRestartCountdownRef.current){autoRestartCountdownRef.current=null;setAutoRestartCountdown(null);}}
  function scheduleAutoRestartCountdown(sessionKey:string|number,completedAtMs:number,seconds:number){const next={sessionKey,deadlineMs:Date.now()+seconds*1000,completedAtMs,secondsLeft:seconds};autoRestartCountdownRef.current=next;setAutoRestartCountdown(next);}
  const [finishingFocus,setFinishingFocus]=useState(false);
  const [search,setSearch]=useState("");
  const [planningDate,setPlanningDate]=useState(localDateKey());
  const [planningMode,setPlanningMode]=useState<"day"|"week">("day");
  const [dailySummaries,setDailySummaries]=useState<{date:string;plannedMinutes:number;sessionCount:number;unscheduledMinutes:number}[]>([]);
  const [updateProgress,setUpdateProgress]=useState<{version:string;pct:number|null}|null>(null);
  const [moreOpen,setMoreOpen]=useState(false);
  const [tourOpen,setTourOpen]=useState(()=>shouldShowTour());
  const moreSheetRef=useDialogFocus(moreOpen,()=>setMoreOpen(false));
  const navigateMobile=(next:Page)=>{setPage(next);setMoreOpen(false);document.querySelector(".page-scroll")?.scrollTo({top:0});};
  const [settingsFocusProfile,setSettingsFocusProfile]=useState(false);
  const openProfile=()=>{setSettingsFocusProfile(true);setMoreOpen(false);setPage("settings");};
  useEffect(()=>{if(page==="settings"&&settingsFocusProfile){const t=setTimeout(()=>{document.getElementById("settings-profile")?.scrollIntoView({behavior:"smooth",block:"start"});setSettingsFocusProfile(false);},60);return ()=>clearTimeout(t);}},[page,settingsFocusProfile]);

  const refresh=useCallback(async()=>{
    const [s,t,st,e,b,l,f,a,prefs,dumps,rhythm]=await Promise.all([listSubjects(),listTasks(),listSubtasks(),listExams(),listBlocks(),listLectures(),listFocusSessions(),getAnalytics(),getSettings(),listBrainDumpItems(),getStudyRhythmData()]);
    const topicRows=await Promise.all(e.map(exam=>listExamTopics(exam.id)));
    setExamTopics(Object.fromEntries(e.map((exam,index)=>[exam.id,topicRows[index]])));
    setSubjects(s);setTasks(t);setSubtasks(st);setExams(e);setBlocks(b);setLectures(l);setSessions(f);setBrainDumpItems(dumps);setAnalytics(a);setStudyRhythmData(rhythm);setSettings(prefs);setFocus(current=>applyPreferredSessionMinutes(current,prefs.preferred_session_minutes));
  },[]);

  const currentTasks=useMemo(()=>tasks.filter(t=>!['completed','cancelled'].includes(t.status)),[tasks]);
  useEffect(()=>{
    // Auto-select today's first task (creation order) when nothing is
    // chosen; never override an explicit choice (incl. "No task") or
    // a running/paused session. A chosen task that was completed or
    // deleted is replaced by the next suggestion.
    if(focus.running||focus.elapsedSeconds>0||focus.mode==="short"||focus.mode==="long")return;
    const chosen=currentTasks.find(t=>t.id===focus.taskId);
    if(chosen||focusTaskExplicitRef.current)return;
    const next=autoFocusTaskId(currentTasks,todayKey,blocks);
    if(next&&next!==focus.taskId)setFocus(current=>current.running||current.elapsedSeconds>0?current:{...current,taskId:next,sessionId:null,firstStartedAt:null});
  },[currentTasks,todayKey,blocks,focus.taskId,focus.running,focus.elapsedSeconds,focus.mode]);
  const energyRecommendations=useMemo(()=>recommendEnergyTasks({tasks:currentTasks,energyLevel,now:new Date(energyClockMinute*60000),limit:3}),[currentTasks,energyLevel,energyClockMinute]);
  const studyRhythm=useMemo<StudyRhythmResult>(()=>calculateStudyRhythm({today:todayKey,...studyRhythmData}),[todayKey,studyRhythmData]);
  const focusElapsed=focus.mode==="flowtime"
    ? focus.elapsedSeconds+(focus.running&&focus.startedAt?Math.max(0,Math.floor((now-focus.startedAt)/1000)):0)
    : Math.min(focus.targetSeconds,focus.elapsedSeconds+(focus.running&&focus.startedAt?Math.max(0,Math.floor((now-focus.startedAt)/1000)):0));
  const focusRemaining=focus.mode==="flowtime"?focusElapsed:Math.max(0,focus.targetSeconds-focusElapsed);
  focusElapsedRef.current=focusElapsed;

  useEffect(()=>{(async()=>{try{await initializeDatabase();await refresh();void maybeWriteDailyAutoBackup(localDateKey());void (async()=>{try{const {checkAutoUpdate}=await import("./lib/auto-update");const update=await checkAutoUpdate();if(!update)return;const yes=await confirmDialog({title:"Update available",message:`StudyFlow ${update.version} is available. Update now? The app will download, install, and restart. Choosing Later only dismisses this prompt — the update stays available.`,confirmLabel:"Update now",cancelLabel:"Later"});if(yes){setUpdateProgress({version:update.version,pct:null});try{await update.downloadAndInstall(pct=>setUpdateProgress({version:update.version,pct}));}catch(e){setUpdateProgress(null);void alertDialog(`The update could not be installed. ${e instanceof Error?e.message:String(e)}`);}}}catch{/* offline or no signed release yet */}})();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setLoading(false);}})();},[refresh]);
  useEffect(()=>{if(energyDate!==todayKey){setEnergyDate(todayKey);setEnergyLevel(readDailyEnergyLevel(todayKey));}},[todayKey,energyDate]);
  useEffect(()=>{
    // 500ms ticks only while the timer runs (smooth ring/completion);
    // otherwise 1s is plenty for date/energy rollover, and hidden tabs
    // skip entirely. A running timer keeps ticking hidden so the
    // completion alert/auto-restart still fire on time.
    const timer=window.setInterval(()=>{
      if(focus.running||document.visibilityState==="visible")setNow(Date.now());
    },focus.running?500:1000);
    const onVisible=()=>{if(document.visibilityState==="visible")setNow(Date.now());};
    document.addEventListener("visibilitychange",onVisible);
    return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible);};
  },[focus.running]);
  useEffect(()=>{if(page!=="focus"&&focusMinimal)setFocusMinimal(false);},[page,focusMinimal]);
  useEffect(()=>{if(!focusMinimal)return;const onKeyDown=(event:KeyboardEvent)=>{if(event.key==="Escape")setFocusMinimal(false);};window.addEventListener("keydown",onKeyDown);return()=>window.removeEventListener("keydown",onKeyDown);},[focusMinimal]);
  useEffect(()=>{if(focus.mode!=="flowtime"&&focus.running&&focus.startedAt&&focusElapsed>=focus.targetSeconds){
    const alertKey=focus.sessionId||focus.firstStartedAt||focus.startedAt;
    // Completion sound always plays, including when auto-restart is on, so
    // the user hears that the session ended before the next one begins.
    if(alertedFocusSessionRef.current!==alertKey){alertedFocusSessionRef.current=alertKey;ringTimerAlert();}
    setFocus(current=>current.running?{...current,elapsedSeconds:current.targetSeconds,running:false,startedAt:null}:current);
    // Auto-restart exactly once per completed session, after a brief
    // cancellable countdown (see the countdown effect): expiry saves/
    // credits it via the idempotent finish path, then starts a fresh
    // session with a new id. On save failure finishFocus keeps the
    // completed state for manual retry and nothing restarts (handled
    // key prevents a retry loop). Cancel leaves it paused-complete.
    const plan=planAutoRestart({...focus,elapsedSeconds:focusElapsed},{enabled:autoRestartFocus,source:"natural-complete"});
    if(plan.action==="countdown"&&autoRestartHandledRef.current!==alertKey){
      autoRestartHandledRef.current=alertKey;
      scheduleAutoRestartCountdown(alertKey??Date.now(),Date.now(),plan.seconds);
    }
  }},[focus.mode,focus.running,focus.startedAt,focus.firstStartedAt,focus.sessionId,focus.targetSeconds,focusElapsed,autoRestartFocus]);
  // Countdown ticker: updates the banner each second-ish and, at
  // expiry, auto-restarts only if this exact completed session is
  // still current and the toggle is still on. The completed session
  // is saved as of its completion instant; the new session starts at
  // expiry, so countdown time is credited to neither.
  useEffect(()=>{
    if(!autoRestartCountdown)return;
    const tick=()=>{
      const current=autoRestartCountdownRef.current;
      if(!current||current.sessionKey!==autoRestartCountdown.sessionKey)return;
      const remaining=autoRestartCountdownRemaining(current.deadlineMs);
      if(remaining>0){
        if(remaining!==current.secondsLeft){const next={...current,secondsLeft:remaining};autoRestartCountdownRef.current=next;setAutoRestartCountdown(next);}
        return;
      }
      autoRestartCountdownRef.current=null;setAutoRestartCountdown(null);
      const focusNow=focusRef.current;
      const keyNow=focusNow.sessionId||focusNow.firstStartedAt||focusNow.startedAt;
      if(keyNow!==current.sessionKey||focusNow.running)return;
      if(planAutoRestart({...focusNow,elapsedSeconds:focusNow.targetSeconds},{enabled:autoRestartFocusRef.current,source:"natural-complete"}).action!=="countdown")return;
      void finishFocusRef.current({autoRestart:true,atMs:current.completedAtMs,restartAtMs:Date.now()});
    };
    const timer=window.setInterval(tick,200);
    tick();
    return()=>window.clearInterval(timer);
  },[autoRestartCountdown?.sessionKey,autoRestartCountdown?.deadlineMs]);
  useEffect(()=>()=>{const context=timerAudioRef.current;timerAudioRef.current=null;if(context&&context.state!=="closed")void context.close().catch(()=>{});},[]);
  const persistenceBucket=Math.floor(now/5000);
  useEffect(()=>{try{const snapshot=focus.running?checkpointFocusState(focus,Date.now()):focus;localStorage.setItem("studyflow-focus",JSON.stringify(snapshot));}catch{/* Focus keeps running in memory if storage is unavailable. */}},[focus,persistenceBucket]);
  useEffect(()=>{const theme=normalizeTheme(settings.theme);document.documentElement.dataset.theme=theme;try{localStorage.setItem("studyflow-theme",theme);localStorage.setItem(isLightTheme(theme)?"studyflow-theme-light":"studyflow-theme-dark",theme);}catch{}},[settings.theme]);
  useEffect(()=>{applyLanguage(settings.language);},[settings.language]);
  // Mirror the timer into Rust so the native mini-timer window shows the
  // same clock (single source of truth here; no second drifting timer).
  useEffect(()=>{
    const sentAt=Date.now();
    // Monotonic version (epoch-based so it survives main-window reloads):
    // the mini window drops stale snapshots and interpolates locally from
    // endsAt between pushes.
    miniTimerVersionRef.current=Math.max(sentAt,miniTimerVersionRef.current+1);
    const payload=JSON.stringify({remaining:focusRemaining,elapsed:focusElapsed,target:focus.targetSeconds,mode:focus.mode,running:focus.running,complete:focus.mode!=="flowtime"&&focusElapsed>=focus.targetSeconds&&focusElapsed>0,endsAt:focus.running&&focus.mode!=="flowtime"?sentAt+focusRemaining*1000:null,sentAt,version:miniTimerVersionRef.current});
    void import("@tauri-apps/api/core").then(({invoke})=>invoke("set_mini_timer_state",{payload})).catch(()=>undefined);
  },[focusRemaining,focusElapsed,focus.targetSeconds,focus.mode,focus.running]);
  function handleEnergyLevelChange(level:EnergyLevel){
    setEnergyLevel(level);
    setEnergyDate(todayKey);
    setRescueRecommendation(null);
    try{localStorage.setItem("studyflow-energy-"+todayKey,level);}catch{ /* Suggestions remain usable for this session. */ }
  }
  function handleGenerateRescue(){
    const {availability,busyBlocks}=buildAvailability(todayKey,settings,lectures,[],[]);
    const todaysBlocks=blocks
      .filter(block=>localDateKey(new Date(block.starts_at))===todayKey&&!["completed","cancelled"].includes(block.status))
      .map(block=>({starts_at:block.starts_at,ends_at:block.ends_at}));
    const recommendation=recommendRescueAction({
      tasks:currentTasks,
      now:new Date(now),
      availability,
      busyBlocks:[...busyBlocks,...todaysBlocks],
      energyLevel,
    });
    setRescueRecommendation(recommendation);
  }
  // Ask before Rescue/Discard overwrite a begun (paused/recovered/running)
  // session; cancelling leaves it completely untouched. No session with
  // recorded time => no dialog, existing behavior unchanged.
  async function confirmReplaceFocusSession(action:string){
    const before={...focusRef.current,elapsedSeconds:focusElapsedRef.current};
    const message=pausedFocusReplacementConfirmation(before,action);
    if(!message)return true;
    if(!await confirmDialog({title:"Replace current session?",message,confirmLabel:"Replace session",danger:true}))return false;
    // Re-check after the dialog: if the session finished, was discarded,
    // or otherwise changed while it was open, the user never agreed to
    // lose THIS session — abort instead of replacing it.
    const after={...focusRef.current,elapsedSeconds:focusElapsedRef.current};
    if(finishInFlightRef.current||!focusSessionUnchanged(before,after)){
      void alertDialog("Your focus session changed while that confirmation was open, so nothing was replaced.");
      return false;
    }
    return true;
  }
  async function handleUseRescue(action:RescueAction){
    cancelAutoRestartCountdown();
    if(finishInFlightRef.current)return;
    if(!await confirmReplaceFocusSession("Rescue Mode"))return;
    setBreakSuggestion(null);
    setFocus({taskId:action.task.id,mode:"pomodoro",targetSeconds:action.durationMinutes*60,elapsedSeconds:0,running:false,startedAt:null,firstStartedAt:null,sessionId:crypto.randomUUID()});
    setRescueRecommendation(null);
    setPage("focus");
  }
  function handleGenerateMissedReplan(horizonDays:1|7){
    const topicWork=exams.flatMap(exam=>{
      const topics=examTopics[exam.id]||[];
      const work=topics.length?topics.filter(topic=>!topic.completed):[{id:"exam-prep-"+exam.id,exam_id:exam.id,title:"General preparation",estimate_minutes:exam.preparation_minutes,difficulty:exam.difficulty,importance:exam.importance,completed:0,virtual:true}];
      return work.map(topic=>({...topic,exam_title:exam.title,exam_starts_at:exam.starts_at,subject_id:exam.subject_id}));
    });
    const result=buildMissedWorkReplan({
      now:new Date(now),
      horizonDays,
      tasks:currentTasks,
      examTopics:topicWork,
      settings,
      lectures,
      existingBlocks:blocks,
    });
    setReplanPreview(result);
  }
  async function handleApplyMissedReplan(){
    if(applyInFlightRef.current)return;
    if(!replanPreview||replanPreview.status!=="ready"||!replanPreview.proposals.some(block=>block.block_type==="study"))return;
    if(replanPreview.proposals.some(block=>new Date(block.starts_at).getTime()<Date.now())){
      setReplanPreview(null);
      void alertDialog("This preview has expired because a proposed time has passed. Generate a fresh preview before applying it.");
      return;
    }
    applyInFlightRef.current=true;setApplyingPlan(true);
    try{
      await applyGeneratedBlocks(replanPreview.startDate,replanPreview.endDate,replanPreview.proposals,replanPreview.replaceBlockIds);
      setReplanPreview(null);
      await refresh();
    }catch(e){
      // Keep the preview so the user can retry; nothing was applied.
      void alertDialog(`The replan could not be applied, so your calendar is unchanged. ${e instanceof Error?e.message:String(e)}`);
    }finally{applyInFlightRef.current=false;setApplyingPlan(false);}
  }
  async function handleSaveStudyDayMarker(date:string,dayType:"rest"|"exception",note:string){
    try{await saveStudyDayMarker(date,dayType,note);await refresh();}
    catch(e){void alertDialog(e instanceof Error?e.message:String(e));}
  }
  async function handleDeleteStudyDayMarker(date:string){
    try{await deleteStudyDayMarker(date);await refresh();}
    catch(e){void alertDialog(e instanceof Error?e.message:String(e));}
  }
  async function handleCreateDemo(){try{await createDemoData();await refresh();}catch(e){setError(String(e));}}
  async function handleSaveTask(data:Partial<Task>&Pick<Task,"title">){const taskId=await saveTask(selectedTask?{...selectedTask,...data,id:selectedTask.id}:data);if(typeof data.resume_point==="string")await saveResumePoint(taskId,data.resume_point);setModal(null);setSelectedTask(null);await refresh();}
  async function handleAddBrainDump(content:string){await saveBrainDumpItem(content);await refresh();}
  async function handleResolveBrainDump(itemId:string){await resolveBrainDumpItem(itemId);await refresh();}
  async function handleSaveFocusResumePoint(taskId:string,note:string){await saveResumePoint(taskId,note);await refresh();}
  async function handleConvertBrainDump(itemId:string){await convertBrainDumpItemToTask(itemId);await refresh();}
  function openNewTask(){setSelectedTask(null);setModal("task");}
  function openEditTask(task:Task){setSelectedTask(task);setModal("task");}
  async function handleSaveSubject(data:Partial<Subject>&Pick<Subject,"name">){await saveSubject(data);setModal(null);await refresh();}
  async function handleSaveExam(data:Partial<Exam>&Pick<Exam,"title"|"starts_at">){await saveExam(data);setModal(null);await refresh();}
  async function handleSaveTopic(data:Partial<ExamTopic>&Pick<ExamTopic,"exam_id"|"title">){await saveExamTopic(data);setModal(null);await refresh();}
  async function handleToggleTopic(topic:ExamTopic,completed:boolean){await toggleExamTopic(topic.id,completed);await refresh();}
  async function handleSaveLecture(data:Partial<Lecture>&Pick<Lecture,"subject_id"|"weekday"|"start_time"|"end_time">){await saveLecture(data);setModal(null);await refresh();}
  async function handleCompleteTask(task:Task){await setTaskStatus(task.id,task.status==="completed"?"not_started":"completed");await refresh();}
  async function handleAddSubtask(taskId:string,title:string){await saveSubtask(taskId,title);await refresh();}
  async function handleToggleSubtask(subtask:Subtask,completed:boolean){await toggleSubtask(subtask.id,completed);await refresh();}
  async function handleDeleteSubtask(subtask:Subtask){if(await confirmDialog({title:"Delete step?",message:`Delete the step “$<UserText>{subtask.title}</UserText>”?`,confirmLabel:"Delete",danger:true})){await deleteSubtask(subtask.id);await refresh();}}

  function enableTimerAudio(){
    try{
      const AudioContextConstructor=window.AudioContext;
      if(!AudioContextConstructor)return;
      const context=timerAudioRef.current||(timerAudioRef.current=new AudioContextConstructor());
      if(context.state==="suspended")void context.resume().catch(()=>{});
    }catch{}
  }
  function ringTimerAlert(){
    const context=timerAudioRef.current;
    if(!context)return;
    if(context.state==="suspended"){void context.resume().then(()=>playTimerAlert(context)).catch(()=>{});return;}
    try{playTimerAlert(context);}catch{}
  }
  function handleToggleAutoRestartFocus(enabled:boolean){
    if(!enabled)cancelAutoRestartCountdown();
    setAutoRestartFocus(enabled);
    try{localStorage.setItem("studyflow-focus-auto-restart",enabled?"1":"0");}catch{/* Preference still applies for this run. */}
    if(enabled)enableTimerAudio();
  }
  function startFocus(){cancelAutoRestartCountdown();enableTimerAudio();setBreakSuggestion(null);setFocus(current=>({...current,running:true,startedAt:Date.now(),firstStartedAt:current.firstStartedAt||Date.now(),sessionId:current.sessionId||crypto.randomUUID(),needsRecovery:false}));}
  // atMs is the shade-tap timestamp for background actions: pause
  // freezes elapsed at the tap, resume anchors startedAt at the tap,
  // so time between tap and JS delivery is never credited/lost.
  function pauseFocus(atMs?:number){cancelAutoRestartCountdown();const at=typeof atMs==="number"&&Number.isFinite(atMs)?atMs:Date.now();setFocus(current=>({...current,elapsedSeconds:elapsedFocusSeconds(current,at),running:false,startedAt:null}));}
  function resumeFocus(atMs?:number){cancelAutoRestartCountdown();const at=typeof atMs==="number"&&Number.isFinite(atMs)?atMs:Date.now();enableTimerAudio();setBreakSuggestion(null);setFocus(current=>({...current,running:true,startedAt:at,firstStartedAt:current.firstStartedAt||at,sessionId:current.sessionId||crypto.randomUUID(),needsRecovery:false}));}
  async function finishFocus(options:{autoRestart?:boolean;atMs?:number;restartAtMs?:number}={}){
    // A manual Finish (in-app or shade) during the countdown cancels
    // the pending auto-restart: finishing deliberately never restarts.
    if(!options.autoRestart)cancelAutoRestartCountdown();
    // Synchronous guard, set before any await: a double-click (or a second
    // Finish button) can never start a second save of the same session.
    if(finishInFlightRef.current)return;
    finishInFlightRef.current=true;
    setFinishingFocus(true);
    try{
      const atMs=typeof options.atMs==="number"&&Number.isFinite(options.atMs)?options.atMs:Date.now();
      const elapsed=elapsedFocusSeconds(focus,atMs);
      if(elapsed<10){setBreakSuggestion(null);setFocus({...focus,elapsedSeconds:0,running:false,startedAt:null,firstStartedAt:null,sessionId:null,needsRecovery:false});return;}
      // Stable id for this logical session; minted+stored first if somehow
      // missing so a retry after a save failure reuses the same id and the
      // idempotent save can never double-count it.
      const sessionId=focus.sessionId||crypto.randomUUID();
      if(!focus.sessionId)setFocus(current=>current.sessionId?current:{...current,sessionId});
      const task=tasks.find(t=>t.id===focus.taskId);
      const suggestedBreak=focus.mode==="flowtime"?flowtimeBreakSuggestionMinutes(elapsed):0;
      const session:Partial<FocusSession> & Pick<FocusSession,"started_at"|"elapsed_seconds">={id:sessionId,task_id:focus.taskId||null,subject_id:task?.subject_id||null,mode:focus.mode,target_minutes:focus.mode==="flowtime"?0:Math.round(focus.targetSeconds/60),started_at:new Date(focus.firstStartedAt||atMs-elapsed*1000).toISOString(),ended_at:new Date(atMs).toISOString(),elapsed_seconds:elapsed,status:"completed"};
      try{
        await saveFocusSession(session);
      }catch(e){
        // Keep the focus state intact (same sessionId) so Finish can be retried.
        void alertDialog(`Your focus session could not be saved, so it is still here for you to retry. ${e instanceof Error?e.message:String(e)}`);
        return;
      }
      if(options.autoRestart){
        // Completed session saved exactly once above (as of atMs, its
        // completion instant); begin the next one now — after the
        // countdown — with the same task/mode/duration and a NEW id.
        setBreakSuggestion(null);
        const restartAtMs=typeof options.restartAtMs==="number"&&Number.isFinite(options.restartAtMs)?options.restartAtMs:Date.now();
        setFocus(buildAutoRestartedFocusState(focus,{now:restartAtMs,sessionId:crypto.randomUUID()}));
      }else{
        setBreakSuggestion(suggestedBreak?{minutes:suggestedBreak,elapsedSeconds:elapsed}:null);
        setFocusTaskExplicit(false);
        setFocus({taskId:nextFocusTaskId(currentTasks,todayKey,focus.taskId,blocks),mode:"pomodoro",targetSeconds:settings.preferred_session_minutes*60,elapsedSeconds:0,running:false,startedAt:null,firstStartedAt:null,sessionId:null});
      }
      try{await refresh();}
      catch(e){void alertDialog(`Your focus session was saved, but the workspace could not be refreshed. ${e instanceof Error?e.message:String(e)}`);}
    }finally{
      finishInFlightRef.current=false;
      setFinishingFocus(false);
    }
  }
  const finishFocusRef=useRef(finishFocus);
  finishFocusRef.current=finishFocus;
  async function startSuggestedBreak(minutes:number){
    cancelAutoRestartCountdown();
    if(finishInFlightRef.current)return;
    if(!await confirmReplaceFocusSession("Starting a break"))return;
    const startedAt=Date.now();
    enableTimerAudio();
    setBreakSuggestion(null);
    setFocus({taskId:"",mode:"short",targetSeconds:Math.max(1,minutes)*60,elapsedSeconds:0,running:true,startedAt,firstStartedAt:startedAt,sessionId:crypto.randomUUID()});
  }
  // Shade Cancel passes skipConfirmation: it discards directly without
  // saving (Mohamed's explicit decision for the shade). The in-app
  // discard button keeps the recorded-time confirmation.
  async function discardFocus(options?:{skipConfirmation?:boolean}){cancelAutoRestartCountdown();if(finishInFlightRef.current)return;if(options?.skipConfirmation!==true&&!await confirmReplaceFocusSession("Discarding this session"))return;setBreakSuggestion(null);setFocusTaskExplicit(false);setFocus({taskId:autoFocusTaskId(currentTasks,todayKey,blocks),mode:"pomodoro",targetSeconds:settings.preferred_session_minutes*60,elapsedSeconds:0,running:false,startedAt:null,firstStartedAt:null,sessionId:null});}

  // Android ongoing shade notification mirrors the focus session
  // (start/pause/resume/complete/auto-restart/finish/discard all flow
  // through this one effect; payload is null when idle, which removes
  // it). No-op on desktop. The chronometer counts in the shade itself,
  // and identical payloads are deduped in the bridge, so UI ticks do
  // not re-post it.
  const focusTaskTitle=tasks.find(t=>t.id===focus.taskId)?.title||"";
  useEffect(()=>{
    void syncFocusNotification(buildFocusNotificationPayload(focus,{taskTitle:focusTaskTitle,autoRestart:autoRestartFocus,displayName:settings.display_name}));
  },[focus,focusTaskTitle,autoRestartFocus,settings.display_name]);
  // Background actions (Pause/Resume/Finish/Cancel/complete/tap) are
  // applied natively to the shade snapshot the moment they are tapped,
  // without opening the app; they land here (live event or startup
  // drain) with their tap timestamp and are applied to the real timer
  // as of that instant. Shade Cancel discards directly, no save, no
  // confirmation; in-app discard keeps its confirmation. Latest
  // handlers via ref so the listener subscribes only once.
  function completeFocusFromNotification(atMs?:number){
    const at=typeof atMs==="number"&&Number.isFinite(atMs)?atMs:Date.now();
    const alertKey=focusRef.current.sessionId||focusRef.current.firstStartedAt||focusRef.current.startedAt;
    if(alertedFocusSessionRef.current!==alertKey){alertedFocusSessionRef.current=alertKey;ringTimerAlert();}
    const plan=planAutoRestart({...focusRef.current,elapsedSeconds:focusRef.current.targetSeconds},{enabled:autoRestartFocusRef.current,source:"notification-complete"});
    if(plan.action==="countdown"){
      if(autoRestartHandledRef.current===alertKey)return;
      autoRestartHandledRef.current=alertKey??at;
      // Same cancellable countdown as in-app completion; the grace
      // runs from delivery (so a late drain still lets the user
      // cancel), while the session is saved as of the completion
      // instant the service reported.
      setFocus(current=>({...current,elapsedSeconds:current.targetSeconds,running:false,startedAt:null}));
      scheduleAutoRestartCountdown(alertKey??at,at,plan.seconds);
    }else{
      setFocus(current=>({...current,elapsedSeconds:current.targetSeconds,running:false,startedAt:null}));
    }
  }
  const autoRestartFocusRef=useRef(autoRestartFocus);
  autoRestartFocusRef.current=autoRestartFocus;
  const focusNotificationHandlersRef=useRef({pauseFocus,resumeFocus,finishFocus,discardFocus,completeFocusFromNotification});
  focusNotificationHandlersRef.current={pauseFocus,resumeFocus,finishFocus,discardFocus,completeFocusFromNotification};
  useEffect(()=>{
    let cancelled=false;
    let unlisten:(()=>void)|undefined;
    const seenIds=new Set<string>();
    let lastAction="";let lastActionAt=0;
    const handle=(meta:{id?:string;action:string;timestampMs?:number;sessionId?:string;source?:string})=>{
      // The same tap can arrive twice (live event + queue flush/drain);
      // ids dedupe exactly, the 1.5s window covers legacy string taps.
      if(meta.id){if(seenIds.has(meta.id))return;seenIds.add(meta.id);}
      else{const at=Date.now();if(meta.action===lastAction&&at-lastActionAt<1500)return;lastAction=meta.action;lastActionAt=at;}
      const snapshot={...focusRef.current,elapsedSeconds:focusElapsedRef.current};
      const decision=decideFocusNotificationAction(meta.action,snapshot,Date.now(),meta);
      const handlers=focusNotificationHandlersRef.current;
      if(decision==="open")setPage("focus");
      else if(decision==="pause")handlers.pauseFocus(meta.timestampMs);
      else if(decision==="resume")handlers.resumeFocus(meta.timestampMs);
      else if(decision==="finish")void handlers.finishFocus({atMs:meta.timestampMs});
      else if(decision==="cancel")void handlers.discardFocus({skipConfirmation:true});
      else if(decision==="complete")handlers.completeFocusFromNotification(meta.timestampMs);
    };
    void (async()=>{
      unlisten=await listenFocusNotificationActions(action=>{
        handle(action);
        // Clear the Rust queue copy of this tap so it cannot replay
        // on the next cold start.
        void takePendingFocusNotificationActions();
      });
      if(cancelled){unlisten?.();return;}
      for(const action of await takePendingFocusNotificationActions())handle(action);
    })();
    return()=>{cancelled=true;unlisten?.();};
  },[]);
  // Pause/play tapped in the circular mini timer: Rust forwards the tap
  // instant here; the main window remains the single owner of the
  // session, so pause/resume/start reuse the exact in-app handlers
  // (timestamp recovery, Rescue/Discard semantics unchanged).
  useEffect(()=>{
    let cancelled=false;let unlisten:(()=>void)|undefined;
    void (async()=>{
      try{
        const {listen}=await import("@tauri-apps/api/event");
        const un=await listen<number>("mini-timer-toggle-pause",event=>{
          if(finishInFlightRef.current)return;
          const at=typeof event.payload==="number"&&Number.isFinite(event.payload)&&event.payload>0?event.payload:Date.now();
          const current=focusRef.current;
          const action=miniTimerToggleAction({running:current.running,elapsed:focusElapsedRef.current,complete:current.mode!=="flowtime"&&focusElapsedRef.current>=current.targetSeconds&&focusElapsedRef.current>0});
          const handlers=focusNotificationHandlersRef.current;
          if(action==="pause")handlers.pauseFocus(at);
          else if(action==="resume")handlers.resumeFocus(at);
          else if(action==="start")handlers.resumeFocus(at);
        });
        if(cancelled){un();return;}
        unlisten=un;
      }catch{/* Browser preview: no native mini window. */}
    })();
    return()=>{cancelled=true;unlisten?.();};
  },[]);

  async function generatePlan(date=planningDate){
    setPlanningDate(date);
    const existing=blocks.filter(b=>localDateKey(new Date(b.starts_at))===date);
    const {availability,busyBlocks}=buildAvailability(date,settings,lectures,existing.filter(b=>b.locked===1||b.source!=="generated"),[]);
    const topicWork=exams.filter(exam=>new Date(exam.starts_at).getTime()>=new Date(`${date}T00:00:00`).getTime()).flatMap(exam=>{
      const topics=examTopics[exam.id]||[];
      const work=topics.length?topics.filter(topic=>!topic.completed):[{id:`exam-prep-${exam.id}`,exam_id:exam.id,title:"General preparation",estimate_minutes:exam.preparation_minutes,difficulty:exam.difficulty,importance:exam.importance,completed:0,virtual:true}];
      return work.map(topic=>({...topic,exam_title:exam.title,exam_starts_at:exam.starts_at,subject_id:exam.subject_id}));
    });
    const result=generateStudyPlan({date,tasks:currentTasks,examTopics:topicWork,availability,busyBlocks,sessionMinutes:settings.preferred_session_minutes,breakMinutes:settings.short_break_minutes,maxDailyMinutes:settings.daily_goal_minutes});
    setProposal(result.proposals);setProposalNote(result.proposals.length?`${formatDuration(result.plannedMinutes)} planned across ${result.sessionCount} focus sessions. ${result.remainingTasks.length?`${result.remainingTasks.length} task or exam topic(s) still need time.`:"All selected work fits."}`:"No study sessions could be placed. Check your availability and unfinished tasks.");
  }
  async function generateWeekPlan(startDate=planningDate){
    setPlanningDate(startDate);
    const topicWork=exams.flatMap(exam=>{
      const topics=examTopics[exam.id]||[];
      const work=topics.length?topics.filter(topic=>!topic.completed):[{id:`exam-prep-${exam.id}`,exam_id:exam.id,title:"General preparation",estimate_minutes:exam.preparation_minutes,difficulty:exam.difficulty,importance:exam.importance,completed:0,virtual:true}];
      return work.map(topic=>({...topic,exam_title:exam.title,exam_starts_at:exam.starts_at,subject_id:exam.subject_id}));
    });
    const result=generateStudyWeek({startDate,days:7,tasks:currentTasks,examTopics:topicWork,settings,lectures,existingBlocks:blocks});
    setProposal(result.proposals);setDailySummaries(result.dailySummaries);
    setProposalNote(result.proposals.length
      ? `${formatDuration(result.plannedMinutes)} planned across 7 days and ${result.sessionCount} focus sessions. ${result.unscheduledMinutes?`${formatDuration(result.unscheduledMinutes)} still needs time.`:"All selected work fits inside this week."}`
      : "No sessions could be placed. Review your available days and unfinished work.");
  }
  async function applyPlan(){
    if(applyInFlightRef.current||!proposal.length)return;
    if(proposal.some(block=>new Date(block.starts_at).getTime()<Date.now())){
      setProposal([]);setDailySummaries([]);
      setProposalNote("This proposal has expired because a proposed time has passed. Generate a fresh plan before applying it.");
      return;
    }
    applyInFlightRef.current=true;setApplyingPlan(true);
    try{
      const endDate=planningMode==="week"?dateAfter(planningDate,6):planningDate;
      await applyGeneratedBlocks(planningDate,endDate,proposal);
      setProposal([]);setDailySummaries([]);
      setProposalNote(planningMode==="week"?"Your weekly study plan has been saved to the calendar.":"Your study plan has been saved to the calendar.");
      await refresh();
    }catch(e){
      void alertDialog(`The plan could not be applied, so your calendar is unchanged. ${e instanceof Error?e.message:String(e)}`);
    }finally{applyInFlightRef.current=false;setApplyingPlan(false);}
  }
  async function updateSettings(key:string,value:string){setSettings(current=>applySettingValue(current,key,value));if(key==="preferred_session_minutes")setFocus(current=>applyPreferredSessionMinutes(current,Number(value)));await setSetting(key,value);const prefs=await getSettings();setSettings(prefs);setFocus(current=>applyPreferredSessionMinutes(current,prefs.preferred_session_minutes));}
  async function handleExport(){
    try{
      const result=await exportBackupToFile(localDateKey());
      if(result.status==="saved")void alertDialog("Your StudyFlow backup was saved. Keep a copy outside the app so it survives an uninstall or a lost device.");
    }catch(e){void alertDialog(`The backup could not be saved, so no file was written. ${e instanceof Error?e.message:String(e)}`);}
  }
  async function handleExportEncrypted(password:string){
    // Same workspace snapshot as the plain export, wrapped in the Rust
    // AES-256-GCM + Argon2id envelope, saved through the native dialog.
    // Success is reported only after the write resolves; a cancelled
    // dialog is reported as cancelled, never as exported.
    const backup=await exportWorkspace();
    const envelope=await encryptBackup(backup,password);
    return exportEncryptedBackupToFile(envelope,localDateKey());
  }
  async function handleImport(file:File,password=""){
    try{
      assertBackupFileSize(file.size);
      const parsed:unknown=JSON.parse(await file.text());
      let backup=parsed;
      if(isEncryptedBackup(parsed)){
        if(!password){void alertDialog("This is an encrypted backup. Type its password in Settings -> Backup first, then choose the file again.");return;}
        // Decrypt before the destructive confirmation: a wrong password
        // or tampered file fails here, with the workspace untouched.
        backup=await decryptBackup(JSON.stringify(parsed),password);
      }
      if(!await confirmDialog({title:"Restore backup?",message:"Restoring a backup replaces the current StudyFlow workspace. Export your current data first if you want to keep it. Continue?",confirmLabel:"Restore",danger:true}))return;
      try{await writeAutoBackup();}catch{/* restore still proceeds; user confirmed replacing data */}
      await restoreWorkspace(backup);
      // The restored workspace knows nothing about a locally persisted
      // in-progress session (it may reference a task that no longer
      // exists): clear it instead of resurrecting it against new data.
      setBreakSuggestion(null);
      setFocus({taskId:"",mode:"pomodoro",targetSeconds:settings.preferred_session_minutes*60,elapsedSeconds:0,running:false,startedAt:null,firstStartedAt:null,sessionId:null});
      try{localStorage.removeItem("studyflow-focus");}catch{/* persistence effect rewrites the cleared state */}
      setProposal([]);setDailySummaries([]);setReplanPreview(null);setRescueRecommendation(null);
      try{await refresh();void alertDialog("Your StudyFlow backup was restored successfully.");}
      catch(e){void alertDialog(`Your backup was restored, but the workspace could not be refreshed. Restart StudyFlow to see it. ${e instanceof Error?e.message:String(e)}`);}
    }
    catch(e){void alertDialog(e instanceof Error?e.message:String(e));}
  }

  if(loading)return <div className="boot-screen"><img className="brand-mark large" src={STUDYFLOW_LOGO} alt="StudyFlow logo"/><div className="boot-title">StudyFlow</div><div className="boot-subtitle">Preparing your workspace</div><div className="loader-line"><span/></div></div>;
  if(error)return <div className="fatal-screen"><img className="brand-mark large" src={STUDYFLOW_LOGO} alt="StudyFlow logo"/><h1>StudyFlow couldn't open its workspace</h1><p>{error}</p><p className="muted">The local database could not be initialized. Check the application installation and restart.</p><button className="button primary" onClick={()=>window.location.reload()}>Try again</button></div>;

  return <div className={`app-shell ${focusMinimal?"minimal-focus-shell":""} ${sidebarCollapsed?"sidebar-collapsed":""}`}>
    <ConfirmHost/>
    {autoRestartCountdown&&<div className="auto-restart-countdown" role="status" aria-live="polite"><span>Session complete. Next session starts in {autoRestartCountdown.secondsLeft}s…</span><button type="button" className="button ghost small" onClick={cancelAutoRestartCountdown}>Cancel</button></div>}
    {updateProgress&&<div className="update-progress-banner" role="status" aria-live="polite"><span>Downloading StudyFlow {updateProgress.version} update{updateProgress.pct===null?"…":` — ${Math.round(updateProgress.pct)}%`}</span><span className="update-progress-track"><span style={{width:updateProgress.pct===null?"35%":`${Math.min(100,Math.max(0,updateProgress.pct))}%`}}/></span></div>}
    <aside className="sidebar">
      <div className="brand"><img className="brand-mark" src={STUDYFLOW_LOGO} alt="StudyFlow logo"/><div><strong>StudyFlow</strong><span>YOUR STUDY SPACE</span></div></div>
      { ["Daily","Planning","Academic"].map(group=><div className="nav-group" key={group}><div className="nav-label">{group}</div>{NAV.filter(item=>item.group===group).map(item=>{const Icon=item.icon;return <button key={item.id} title={item.label} aria-label={item.label} className={`nav-item ${page===item.id?"active":""}`} onClick={()=>setPage(item.id as Page)}><Icon size={17}/><span>{item.label}</span>{item.id==="tasks"&&currentTasks.length>0&&<small>{currentTasks.length}</small>}</button>;})}</div>) }
      <div className="sidebar-spacer"/>
      <div className="sidebar-goal"><div className="goal-top"><span>Daily focus goal</span><Target size={15}/></div><strong>{formatDuration(settings.daily_goal_minutes)}</strong><div className="goal-meter"><span style={{width:`${Math.min(100,(((analytics?.todaySeconds??0)/60/settings.daily_goal_minutes)*100))}%`}}/></div><small>Build a little momentum today.</small></div>
      <button title="Settings" aria-label="Settings" data-tour="more-settings" className={`nav-item settings-link ${page==="settings"?"active":""}`} onClick={()=>setPage("settings")}><Settings2 size={17}/><span>Settings</span></button>
      <div className="sidebar-foot"><span className="status-dot"/> All data stays on this device</div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <button className="icon-button sidebar-toggle" title={sidebarCollapsed?"Show sidebar":"Hide sidebar"} aria-label={sidebarCollapsed?"Show sidebar":"Hide sidebar"} aria-expanded={!sidebarCollapsed} onClick={toggleSidebar}><PanelLeft size={17}/></button>
        <div className="breadcrumb"><span>StudyFlow</span><span className="crumb-slash">/</span><strong>{titleFor(page)}</strong></div>
        <div className="top-actions"><div className="date-chip"><CalendarDays size={15}/>{new Intl.DateTimeFormat(languageLocale(storedLanguage()),{weekday:"short",month:"short",day:"numeric"}).format(new Date())}</div><button className="icon-button" title="Toggle theme" onClick={()=>{let remembered:string|null=null;try{remembered=localStorage.getItem(isLightTheme(settings.theme)?"studyflow-theme-dark":"studyflow-theme-light");}catch{}void updateSettings("theme",toggledTheme(settings.theme,remembered));}}>{isLightTheme(settings.theme)?<Moon size={17}/>:<Sun size={17}/>}</button><button className="avatar-button" title="Open profile in Settings" aria-label="Open profile in Settings" onClick={openProfile} dir="auto">{settings.profile_avatar?<img src={settings.profile_avatar} alt=""/>:firstName(settings.display_name)?[...firstName(settings.display_name)][0].toUpperCase():"S"}</button></div>
      </header>
      <div className="page-scroll">
        {page==="dashboard"&&<Dashboard tasks={tasks} subtasks={subtasks} subjects={subjects} exams={exams} todaySeconds={analytics?.todaySeconds??0} settings={settings} energyLevel={energyLevel} energyRecommendations={energyRecommendations} onEnergyLevelChange={handleEnergyLevelChange} rescueRecommendation={rescueRecommendation} onGenerateRescue={handleGenerateRescue} onDismissRescue={()=>setRescueRecommendation(null)} onUseRescue={handleUseRescue} blocks={blocks} brainDumpItems={brainDumpItems} onResolveBrainDump={handleResolveBrainDump} onConvertBrainDump={handleConvertBrainDump} onNavigate={setPage} onAddTask={openNewTask} onEditTask={openEditTask} onDeleteSubtask={handleDeleteSubtask} onAddSubject={()=>setModal("subject")} onComplete={handleCompleteTask} onAddSubtask={handleAddSubtask} onToggleSubtask={handleToggleSubtask} onDemo={handleCreateDemo} onFocus={()=>setPage("focus")} onStartFocusTask={(taskId?:string)=>{if(taskId)setFocusTaskExplicit(true);if(taskId&&!focus.running&&focus.elapsedSeconds===0)setFocus(current=>({...current,taskId,sessionId:null,firstStartedAt:null}));setPage("focus");}}/>}
        {page==="planner"&&<Planner tasks={currentTasks} settings={settings} displayName={settings.display_name} blocks={blocks} proposals={proposal} note={proposalNote} date={planningDate} mode={planningMode} dailySummaries={dailySummaries} replanPreview={replanPreview} onGenerateReplan={handleGenerateMissedReplan} onApplyReplan={handleApplyMissedReplan} onDiscardReplan={()=>setReplanPreview(null)} onModeChange={mode=>{setPlanningMode(mode);setProposal([]);setDailySummaries([]);setProposalNote("");}} onDateChange={date=>{setPlanningDate(date);setProposal([]);setDailySummaries([]);setProposalNote("");}} onGenerate={date=>planningMode==="week"?generateWeekPlan(date||planningDate):generatePlan(date)} applying={applyingPlan} onApply={applyPlan} onClear={()=>{setProposal([]);setDailySummaries([]);setProposalNote("");}}/>}
        {page==="calendar"&&<CalendarPage blocks={blocks} lectures={lectures} onAddLecture={()=>setModal("lecture")}/>}
        {page==="tasks"&&<TasksPage tasks={tasks} subtasks={subtasks} subjects={subjects} search={search} onSearch={setSearch} onAdd={openNewTask} onEdit={openEditTask} onComplete={handleCompleteTask} onAddSubtask={handleAddSubtask} onToggleSubtask={handleToggleSubtask} onDeleteSubtask={handleDeleteSubtask} onDelete={async id=>{if(await confirmDialog({title:"Delete task?",message:"Delete this task and all of its steps?",confirmLabel:"Delete",danger:true})){await deleteTask(id);await refresh();}}}/>}
        {page==="subjects"&&<SubjectsPage subjects={subjects} tasks={tasks} onAdd={()=>setModal("subject")} onDelete={async id=>{if(await confirmDialog({title:"Delete subject?",message:"Delete this subject? Related tasks will remain but become unassigned.",confirmLabel:"Delete",danger:true})){await deleteSubject(id);await refresh();}}}/>}
        {page==="exams"&&<ExamsPage exams={exams} topics={examTopics} onAdd={()=>setModal("exam")} onAddTopic={examId=>{setSelectedExamId(examId);setModal("topic");}} onToggleTopic={handleToggleTopic}/> }
        {page==="focus"&&<FocusPage blocks={blocks} displayName={settings.display_name} focus={{...focus,elapsedSeconds:focusElapsed}} remaining={focusRemaining} tasks={currentTasks} sessions={sessions} todaySeconds={analytics?.todaySeconds??0} todaySessionCount={analytics?.todaySessionCount??0} finishing={finishingFocus} brainDumpCount={brainDumpItems.length} minimalMode={focusMinimal} onToggleMinimal={()=>setFocusMinimal(value=>!value)} onAddBrainDump={handleAddBrainDump} onSaveResumePoint={handleSaveFocusResumePoint} autoRestart={autoRestartFocus} onToggleAutoRestart={handleToggleAutoRestartFocus} onStart={startFocus} onPause={pauseFocus} onResume={resumeFocus} onFinish={()=>void finishFocus()} onDiscard={discardFocus} breakSuggestion={breakSuggestion} onDismissBreakSuggestion={()=>setBreakSuggestion(null)} onStartSuggestedBreak={startSuggestedBreak} onTask={taskId=>{if(!finishInFlightRef.current){setFocusTaskExplicit(true);setFocus(current=>({...current,taskId,sessionId:!current.running&&current.elapsedSeconds===0?null:current.sessionId,firstStartedAt:!current.running&&current.elapsedSeconds===0?null:current.firstStartedAt}));}}} onMode={mode=>{if(finishInFlightRef.current)return;setBreakSuggestion(null);setFocus(current=>({...current,mode,sessionId:!current.running&&current.elapsedSeconds===0?null:current.sessionId,firstStartedAt:!current.running&&current.elapsedSeconds===0?null:current.firstStartedAt,targetSeconds:mode==="flowtime"?0:mode==="pomodoro"||mode==="deep"?settings.preferred_session_minutes*60:mode==="short"?settings.short_break_minutes*60:settings.long_break_minutes*60}));}} onDuration={minutes=>{setFocus(current=>({...current,targetSeconds:minutes*60}));void updateSettings("preferred_session_minutes",String(minutes));}}/>}
        {page==="translator"&&<TranslatorPage/>}
        {page==="statistics"&&<StatisticsPage analytics={analytics} exams={exams} studyDays={studyRhythmData.studyDays} studyRhythm={studyRhythm} markers={studyRhythmData.markers} onSaveMarker={handleSaveStudyDayMarker} onDeleteMarker={handleDeleteStudyDayMarker}/>}
        {page==="settings"&&<SettingsPage settings={settings} onUpdate={updateSettings} onExport={handleExport} onExportEncrypted={handleExportEncrypted} onImport={handleImport} onReplayTour={()=>setTourOpen(true)} onSaveName={name=>updateSettings("display_name",name)} onSaveAvatar={avatar=>updateSettings("profile_avatar",avatar)}/>} 
      </div>
    </main>

    {/* Mobile-only navigation (hidden above 720px, where the sidebar is used). */}
    <nav className="bottom-nav" aria-label="Primary">
      {MOBILE_PRIMARY_IDS.map(id=>NAV.find(item=>item.id===id)!).filter(Boolean).map(item=>{const Icon=item.icon;return <button key={item.id} className={`bottom-nav-item ${page===item.id?"active":""}`} aria-current={page===item.id?"page":undefined} onClick={()=>navigateMobile(item.id as Page)}><Icon size={21}/><span>{MOBILE_LABELS[item.id]||item.label}</span>{item.id==="tasks"&&currentTasks.length>0&&<small className="bottom-nav-badge">{currentTasks.length}</small>}</button>;})}
      <button data-tour="more-settings" className={`bottom-nav-item ${moreOpen||(!MOBILE_PRIMARY_IDS.includes(page))?"active":""}`} aria-haspopup="dialog" aria-expanded={moreOpen} onClick={()=>setMoreOpen(true)}><MoreHorizontal size={21}/><span>More</span></button>
    </nav>
    {moreOpen&&<div className="more-sheet-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setMoreOpen(false);}}>
      <div ref={moreSheetRef} tabIndex={-1} className="more-sheet" role="dialog" aria-modal="true" aria-label="More destinations">
        <div className="more-sheet-handle"/>
        <div className="more-sheet-heading"><strong>More</strong><button className="icon-button" aria-label="Close menu" onClick={()=>setMoreOpen(false)}><X size={18}/></button></div>
        <div className="more-sheet-grid">
          {NAV.filter(item=>!MOBILE_PRIMARY_IDS.includes(item.id)).map(item=>{const Icon=item.icon;return <button key={item.id} className={`more-sheet-item ${page===item.id?"active":""}`} aria-current={page===item.id?"page":undefined} onClick={()=>navigateMobile(item.id as Page)}><Icon size={19}/><span>{item.label}</span></button>;})}
          <button className={`more-sheet-item ${page==="settings"?"active":""}`} aria-current={page==="settings"?"page":undefined} onClick={()=>navigateMobile("settings")}><Settings2 size={19}/><span>Settings</span></button>
          <button className="more-sheet-item" onClick={()=>{setMoreOpen(false);setTourOpen(true);}}><LifeBuoy size={19}/><span>App tour</span></button>
        </div>
        <div className="more-sheet-foot"><span className="status-dot"/> All data stays on this device</div>
      </div>
    </div>}
    {modal&&<Modal title={{task:selectedTask?"Edit task":"Create a task",subject:"Add a subject",exam:"Add an exam",lecture:"Add a lecture",topic:"Add an exam topic"}[modal]} onClose={()=>{setModal(null);setSelectedTask(null);}}>
      {modal==="task"&&<TaskForm subjects={subjects} initialTask={selectedTask||undefined} onSave={handleSaveTask} onCancel={()=>{setModal(null);setSelectedTask(null);}}/>}
      {modal==="subject"&&<SubjectForm onSave={handleSaveSubject} onCancel={()=>setModal(null)}/>}
      {modal==="exam"&&<ExamForm subjects={subjects} onSave={handleSaveExam} onCancel={()=>setModal(null)}/>}
      {modal==="lecture"&&<LectureForm subjects={subjects} onSave={handleSaveLecture} onCancel={()=>setModal(null)}/>}
      {modal==="topic"&&<TopicForm examId={selectedExamId} onSave={handleSaveTopic} onCancel={()=>setModal(null)}/> }
    </Modal>}
    <AppTour open={tourOpen} onClose={()=>setTourOpen(false)} onNavigate={next=>{setMoreOpen(false);setModal(null);setFocusMinimal(false);setPage(next);}}/>
  </div>;
}

/** User-authored text (subject/task/exam/topic names, notes, profile):
    rendered verbatim in every interface language. */
function UserText({children}:{children:ReactNode}){return <span data-no-translate dir="auto">{children}</span>;}
function PageHeading({eyebrow,title,description,action}:{eyebrow:string;title:string;description:string;action?:ReactNode}){return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action&&<div className="heading-action">{action}</div>}</div>;}
function Metric({label,value,detail,icon:Icon,accent="mint",trend}:{label:string;value:string;detail:string;icon:ElementType;accent?:string;trend?:string}){return <div className="metric-card"><div className={`metric-icon ${accent}`}><Icon size={18}/></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-detail">{trend&&<span className="trend-pill"><ArrowUpRight size={12}/>{trend}</span>}{detail}</div></div>;}
function EmptyState({icon:Icon,title,description,action}:{icon:ElementType;title:string;description:string;action?:ReactNode}){return <div className="empty-state"><div className="empty-icon"><Icon size={23}/></div><strong>{title}</strong><p>{description}</p>{action}</div>;}

function Dashboard({tasks,subtasks,subjects,exams,blocks,todaySeconds,settings,energyLevel,energyRecommendations,onEnergyLevelChange,rescueRecommendation,onGenerateRescue,onDismissRescue,onUseRescue,brainDumpItems,onResolveBrainDump,onConvertBrainDump,onNavigate,onAddTask,onEditTask,onDeleteSubtask,onAddSubject,onComplete,onAddSubtask,onToggleSubtask,onDemo,onFocus,onStartFocusTask}:{blocks:PlannedBlock[];tasks:Task[];subtasks:Subtask[];subjects:Subject[];exams:Exam[];todaySeconds:number;settings:Settings;energyLevel:EnergyLevel;energyRecommendations:EnergyRecommendation[];onEnergyLevelChange:(level:EnergyLevel)=>void;rescueRecommendation:RescueRecommendation|null;onGenerateRescue:()=>void;onDismissRescue:()=>void;onUseRescue:(action:RescueAction)=>void;brainDumpItems:BrainDumpItem[];onResolveBrainDump:(id:string)=>void;onConvertBrainDump:(id:string)=>void;onNavigate:(p:Page)=>void;onAddTask:()=>void;onEditTask:(task:Task)=>void;onDeleteSubtask:(subtask:Subtask)=>void;onAddSubject:()=>void;onComplete:(task:Task)=>void;onAddSubtask:(taskId:string,title:string)=>void;onToggleSubtask:(subtask:Subtask,completed:boolean)=>void;onDemo:()=>void;onFocus:()=>void;onStartFocusTask:(taskId?:string)=>void}){
  const completed=tasks.filter(t=>t.status==="completed").length;const open=tasks.filter(t=>!['completed','cancelled'].includes(t.status));const dueSoon=exams.filter(e=>daysUntil(e.starts_at)>=0).sort((a,b)=>a.starts_at.localeCompare(b.starts_at)).slice(0,2);
  const progress=Math.min(100,todaySeconds/60/settings.daily_goal_minutes*100);
  const resumeTask=[...tasks].filter(t=>t.resume_point?.trim()).sort((a,b)=>(b.resume_updated_at||"").localeCompare(a.resume_updated_at||""))[0];
  return <>
    <PageHeading eyebrow={new Intl.DateTimeFormat(languageLocale(storedLanguage()),{weekday:"long",month:"long",day:"numeric"}).format(new Date()).toUpperCase()} title={greetingLine(settings.display_name,new Date().getHours(),localDateKey())} description="A clear plan, one focused session at a time." action={<button className="button primary" onClick={onAddTask}><Plus size={16}/> New task</button>}/>
    {(()=>{const upNext=pickUpNext(blocks,tasks,new Date().toISOString());const doneToday=tasks.filter(t=>t.status==="completed").length;return <>
    <section className="mobile-up-next" aria-label="Up next" data-tour="home-up-next">
      <div className="mobile-up-next-kicker">UP NEXT</div>
      {upNext?<>
        <strong><UserText>{upNext.kind==="block"?upNext.block.title:upNext.task.title}</UserText></strong>
        <span>{upNext.kind==="block"?`${formatTime(upNext.block.starts_at)} – ${formatTime(upNext.block.ends_at)}${upNext.task?.subject_name?` · ${upNext.task.subject_name}`:""}`:`${upNext.task.subject_name||upNext.task.category} · ${formatDuration(Math.max(0,upNext.task.estimate_minutes-upNext.task.actual_minutes))} left`}</span>
        <button type="button" className="button primary mobile-up-next-start" onClick={()=>onStartFocusTask(upNext.kind==="block"?upNext.block.task_id||undefined:upNext.task.id)}><Zap size={16}/> Start focus</button>
      </>:<>
        <strong>Nothing scheduled yet</strong>
        <span>Add a task or build today's plan, then start one focused session.</span>
        <button type="button" className="button primary mobile-up-next-start" onClick={()=>onNavigate("planner")}><Sparkles size={16}/> Plan today</button>
      </>}
    </section>
    <div className="mobile-today-stats">
      <div><span>Focus today</span><strong>{formatDuration(Math.floor(todaySeconds/60))}</strong></div>
      <div><span>Tasks done</span><strong>{doneToday} / {tasks.filter(t=>t.status!=="cancelled").length}</strong></div>
    </div>
    </>;})()}
    <div className="dashboard-banner" data-tour="home-start"><div className="banner-copy"><div className="banner-kicker"><Sparkles size={14}/> YOUR DAY, MADE CLEARER</div><h2>Make room for what matters.</h2><p dir="auto">{dashboardBannerLine(settings.display_name,localDateKey())}</p><button className="button banner-button" onClick={onFocus}><Zap size={15}/> Start a focus session</button></div><div className="banner-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="art-core">{settings.profile_avatar?<img className="banner-avatar" src={settings.profile_avatar} alt=""/>:<Target size={37}/>}</div><div className="art-star star-one">✦</div><div className="art-star star-two">✧</div><div className="art-star star-three">·</div></div></div>
    <div className="metrics-grid"><Metric label="Focus today" value={formatDuration(Math.floor(todaySeconds/60))} detail="Recorded study time" icon={Clock3}/><Metric label="Open tasks" value={String(open.length).padStart(2,"0")} detail={`${completed} completed overall`} icon={ListChecks} accent="violet"/><Metric label="Subjects" value={String(subjects.length).padStart(2,"0")} detail="In your workspace" icon={BookOpen} accent="amber"/><Metric label="Daily goal" value={`${Math.round(progress)}%`} detail={`${formatDuration(settings.daily_goal_minutes)} target`} icon={Target} accent="blue"/></div>

    <section className="panel energy-panel" aria-labelledby="energy-heading">
      <div className="energy-panel-top">
        <div className="energy-panel-copy">
          <div className="eyebrow">ENERGY-AWARE SUGGESTIONS</div>
          <h2 id="energy-heading">What feels doable today?</h2>
          <p>Choose your energy level. Urgent work stays visible at every level.</p>
        </div>
        <div className="energy-level-switch" role="group" aria-label="Today's energy level">
          {([{value:"high",label:"High",detail:"Deep work",icon:Zap},{value:"medium",label:"Medium",detail:"Balanced",icon:Activity},{value:"low",label:"Low",detail:"Quick wins",icon:Leaf}] as const).map(option=>{const Icon=option.icon;return <button key={option.value} type="button" className={"energy-level-option " + (energyLevel===option.value?"active":"")} aria-pressed={energyLevel===option.value} onClick={()=>onEnergyLevelChange(option.value)}><Icon size={16}/><span><strong>{option.label}</strong><small>{option.detail}</small></span></button>;})}
        </div>
      </div>
      <div className="energy-recommendation-grid">
        {energyRecommendations.length?energyRecommendations.map(item=><article className={"energy-task-card " + (item.isUrgent?"urgent":"")} key={item.task.id}>
          <div className="energy-task-meta"><span className="energy-fit-label">{item.fitLabel}</span>{item.isUrgent&&<span className="energy-urgent-label">Priority</span>}</div>
          <strong className="energy-task-title"><UserText>{item.task.title}</UserText></strong>
          <p>{item.reason}</p>
          <div className="energy-task-footer"><span>{formatDuration(item.remainingMinutes)} remaining</span><button type="button" className="text-button" onClick={()=>onEditTask(item.task)}>Open task <ArrowUpRight size={13}/></button></div>
        </article>):<div className="energy-empty"><Sparkles size={16}/><span>No open tasks to recommend yet. Add a task and StudyFlow will find a sensible next step.</span></div>}
      </div>
    </section>

    <section className="panel rescue-panel" aria-labelledby="rescue-heading">
      <div className="rescue-panel-heading">
        <div className="rescue-icon"><LifeBuoy size={18}/></div>
        <div className="rescue-heading-copy">
          <div className="eyebrow">WHEN THE DAY GETS OFF TRACK</div>
          <h2 id="rescue-heading">Rescue Mode</h2>
          <p>Forget catching up on everything. Find one useful step you can still take today.</p>
        </div>
        {!rescueRecommendation&&<button type="button" className="button secondary rescue-generate" onClick={onGenerateRescue}><Sparkles size={14}/> Find a small next step</button>}
      </div>
      {rescueRecommendation&&(
        <div className="rescue-result">
          {rescueRecommendation.status==="ready"&&rescueRecommendation.action?(
            <>
              <div className="rescue-result-meta"><span className="rescue-duration">{rescueRecommendation.action.durationMinutes} min focus step</span>{rescueRecommendation.action.isUrgent&&<span className="rescue-urgent">Important deadline</span>}</div>
              <strong className="rescue-task-title"><UserText>{rescueRecommendation.action.task.title}</UserText></strong>
              <p>{rescueRecommendation.action.reason}</p>
              <div className="rescue-time-note">Suggested free window: {new Date(rescueRecommendation.action.startsAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})} – {new Date(rescueRecommendation.action.endsAt).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}. Existing calendar blocks stay untouched. The Focus Room timer will remain paused until you start it.</div>
              <div className="rescue-actions"><button type="button" className="button primary" onClick={()=>onUseRescue(rescueRecommendation.action!)}>Prepare in Focus Room <ArrowRight size={14}/></button><button type="button" className="button ghost" onClick={onDismissRescue}>Dismiss</button></div>
            </>
          ):(
            <>
              <p className="rescue-no-action">{rescueRecommendation.message}</p>
              <button type="button" className="button ghost" onClick={onDismissRescue}>Close</button>
            </>
          )}
        </div>
      )}
    </section>
    <div className="dashboard-columns"><section className="panel today-panel"><div className="panel-heading"><div><div className="eyebrow">YOUR NEXT STEPS</div><h2>Today's priorities</h2></div><button className="icon-button subtle" onClick={()=>onNavigate("tasks")}><MoreHorizontal size={18}/></button></div>
      {open.length ? (
        <div className="task-preview-list">{open.slice(0,5).map(task=><TaskRow key={task.id} task={task} subtasks={subtasks.filter(item=>item.task_id===task.id)} onComplete={()=>onComplete(task)} onEdit={onEditTask} onDeleteSubtask={onDeleteSubtask} onAddSubtask={onAddSubtask} onToggleSubtask={onToggleSubtask}/>)}</div>
      ) : (
        <EmptyState icon={CheckCircle2} title="Nothing urgent on your list" description={emptyTasksLine(settings.display_name)} action={<button className="button secondary small" onClick={onAddTask}><Plus size={14}/> Add a task</button>} />
      )}
      <button className="panel-footer-link" onClick={()=>onNavigate("tasks")}>View all tasks <ArrowRight size={14}/></button>
    </section><section className="panel right-panel"><div className="panel-heading"><div><div className="eyebrow">KEEP YOUR MOMENTUM</div><h2>Daily focus</h2></div><div className="soft-icon"><Target size={17}/></div></div><div className="focus-progress"><div className="progress-ring" style={{background:`conic-gradient(var(--mint) ${progress*3.6}deg, var(--surface-3) 0deg)`}}><div className="progress-ring-inner"><strong>{Math.round(progress)}%</strong><span>of goal</span></div></div><div className="focus-progress-copy"><strong>{formatDuration(Math.floor(todaySeconds/60))}</strong><span>of {formatDuration(settings.daily_goal_minutes)} focused</span><p dir="auto">{goalLine(settings.display_name,progress>=100,localDateKey())}</p></div></div><div className="goal-tip"><Sparkles size={15}/><span>Try a 25-minute session to get started without overthinking it.</span></div><button className="button secondary full" onClick={onFocus}>Open focus room <ArrowRight size={15}/></button></section></div>
    <div className="lower-grid">
      <section className="panel resume-point-card">
        <div className="panel-heading"><div><div className="eyebrow">PICK UP WHERE YOU LEFT OFF</div><h2>Last stopping point</h2></div><div className="soft-icon"><BookOpen size={17}/></div></div>
        {resumeTask?<div className="resume-point-content"><strong><UserText>{resumeTask.title}</UserText></strong><span>{resumeTask.subject_name?<UserText>{resumeTask.subject_name}</UserText>:resumeTask.category}</span><p><UserText>{resumeTask.resume_point}</UserText></p><button className="button secondary full" onClick={()=>onEditTask(resumeTask)}>Update stopping point <Pencil size={14}/></button></div>:<div className="compact-empty">Save where you stopped in a task, and it will appear here when you return.</div>}
      </section>
      <section className="panel brain-dump-inbox">
        <div className="panel-heading"><div><div className="eyebrow">CLEAR YOUR HEAD</div><h2>Brain Dump</h2></div><span className="toolbar-count">{brainDumpItems.length} open</span></div>
        {brainDumpItems.length?brainDumpItems.slice(0,4).map(item=><div className="brain-dump-inbox-row" key={item.id}><span><UserText>{item.content}</UserText></span><div><button type="button" className="text-button" onClick={()=>onConvertBrainDump(item.id)}>Turn into task</button><button type="button" className="icon-button subtle" onClick={()=>onResolveBrainDump(item.id)} title="Resolve thought"><Check size={15}/></button></div></div>):<div className="compact-empty">Capture a passing thought in Focus Room. It will wait here until you are ready.</div>}
      </section>
    </div>
    <div className="lower-grid"><section className="panel"><div className="panel-heading"><div><div className="eyebrow">LOOKING AHEAD</div><h2>Upcoming exams</h2></div><button className="text-button" onClick={()=>onNavigate("exams")}>View all <ArrowRight size={14}/></button></div>{dueSoon.length?dueSoon.map(exam=><div className="exam-preview" key={exam.id}><div className="exam-date"><strong>{new Date(exam.starts_at).getDate()}</strong><span>{new Intl.DateTimeFormat(languageLocale(storedLanguage()),{month:"short"}).format(new Date(exam.starts_at))}</span></div><div className="exam-preview-copy"><strong><UserText>{exam.title}</UserText></strong><span>{exam.subject_name?<UserText>{exam.subject_name}</UserText>:"General"} · {daysUntil(exam.starts_at)===0?"Today":`${daysUntil(exam.starts_at)} days left`}</span></div><ArrowRight size={15}/></div>):<div className="compact-empty">No upcoming exams. Add one when a date is confirmed.</div>}</section><section className="panel"><div className="panel-heading"><div><div className="eyebrow">YOUR ACADEMIC SPACE</div><h2>Subjects</h2></div><button className="text-button" onClick={()=>onNavigate("subjects")}>Manage <ArrowRight size={14}/></button></div>{subjects.length?subjects.slice(0,4).map(s=><div className="subject-mini" key={s.id}><span className="subject-dot" style={{background:s.color}}/><strong><UserText>{s.name}</UserText></strong><span>{tasks.filter(t=>t.subject_id===s.id&&!['completed','cancelled'].includes(t.status)).length} open tasks</span></div>):<div className="compact-empty">Your subjects will appear here once added. <button onClick={onAddSubject}>Add your first subject</button></div>}</section></div>
    {!subjects.length&&!tasks.length&&<div className="setup-strip"><div><strong>New to StudyFlow?</strong><span>Load a small sample workspace to see how the planner fits together.</span></div><button className="button secondary small" onClick={onDemo}><Sparkles size={14}/> Explore sample data</button></div>}
  </>;
}

function TaskRow({task,subtasks,onComplete,onEdit,onDeleteSubtask,onAddSubtask,onToggleSubtask}:{task:Task;subtasks:Subtask[];onComplete:()=>void;onEdit:(task:Task)=>void;onDeleteSubtask:(subtask:Subtask)=>void;onAddSubtask:(taskId:string,title:string)=>void;onToggleSubtask:(subtask:Subtask,completed:boolean)=>void}){
 const [expanded,setExpanded]=useState(false);const [draft,setDraft]=useState("");const completed=subtasks.filter(item=>item.completed).length;
 return <div className="task-row-wrap"><div className={`task-row ${task.status==="completed"?"is-done":""}`}><button className="check-button" onClick={onComplete} title="Mark complete">{task.status==="completed"?<CheckCircle2 size={19}/>:<Circle size={19}/>}</button><div className="task-row-main"><strong><UserText>{task.title}</UserText></strong><span>{task.subject_name?<UserText>{task.subject_name}</UserText>:task.category} {task.due_at?`· Due ${formatDate(task.due_at)}`:""}</span></div>{(task.priority==="high"||task.priority==="medium")&&<span className={`priority-flag ${task.priority}`} title={`${task.priority} priority`} aria-label={`${task.priority} priority`}><Flag size={13}/></span>}<span className={`priority-dot ${task.priority}`} title={task.priority}/><span className="task-estimate">{formatDuration(task.estimate_minutes)}</span><button className="subtask-toggle" onClick={()=>setExpanded(value=>!value)} title="Show task steps">{subtasks.length?`${completed}/${subtasks.length} steps`:"+ Steps"}<ChevronDown size={13}/></button><button className="icon-button task-edit-button" onClick={()=>onEdit(task)} title="Edit task"><Pencil size={14}/></button></div>
 {subtasks.length>0&&<div className="subtask-progress" aria-hidden="true"><span style={{width:`${completed/subtasks.length*100}%`}}/></div>}{expanded&&<div className="subtask-panel">{subtasks.map(item=><div className={`subtask-item ${item.completed?"done":""}`} key={item.id}><label><input type="checkbox" checked={!!item.completed} onChange={e=>onToggleSubtask(item,e.target.checked)}/><span><UserText>{item.title}</UserText></span></label><button type="button" className="subtask-delete" onClick={()=>onDeleteSubtask(item)} title="Delete step"><X size={12}/></button></div>)}<form className="subtask-add" onSubmit={e=>{e.preventDefault();if(draft.trim()){onAddSubtask(task.id,draft.trim());setDraft("");}}}><input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Add a small next step..."/><button type="submit" disabled={!draft.trim()}><Plus size={14}/> Add step</button></form></div>}</div>;
}

function TasksPage({tasks,subtasks,subjects,search,onSearch,onAdd,onEdit,onComplete,onAddSubtask,onToggleSubtask,onDeleteSubtask,onDelete}:{tasks:Task[];subtasks:Subtask[];subjects:Subject[];search:string;onSearch:(v:string)=>void;onAdd:()=>void;onEdit:(task:Task)=>void;onComplete:(t:Task)=>void;onAddSubtask:(taskId:string,title:string)=>void;onToggleSubtask:(subtask:Subtask,completed:boolean)=>void;onDeleteSubtask:(subtask:Subtask)=>void;onDelete:(id:string)=>void}){
  const [range,setRange]=useState<TaskRange>("today");
  const searched=tasks.filter(t=>`${t.title} ${t.subject_name||""} ${t.category}`.toLowerCase().includes(search.toLowerCase()));
  const filtered=filterTasksByRange(searched,range,localDateKey());
  const groups=groupTasksForMobile(filtered,localDateKey());
  return <><PageHeading eyebrow="STAY ON TOP OF IT" title="Your tasks" description="Keep your academic work clear, actionable, and moving forward." action={<button className="button primary" data-tour="tasks-add" onClick={onAdd}><Plus size={16}/> New task</button>}/><div className="toolbar"><div className="search-box" data-tour="tasks-search"><SearchIcon/><input value={search} onChange={e=>onSearch(e.target.value)} placeholder="Search tasks or subjects..." aria-label="Search tasks"/></div><div className="toolbar-count">{filtered.length} tasks</div></div>
    <div className="task-range-filter" role="group" aria-label="Task range" data-tour="tasks-filter">
      {([["today","Today"],["upcoming","Upcoming"],["all","All"]] as [TaskRange,string][]).map(([value,label])=><button key={value} type="button" className={range===value?"selected":""} aria-pressed={range===value} onClick={()=>setRange(value)}>{label}</button>)}
    </div>
    <div className="task-groups">{groups.length?groups.map(group=><section className="panel task-group" key={group.name}><div className="group-heading"><h2>{group.name}</h2><span>{group.items.length}</span></div>{group.items.map(task=><div className="task-manage-row" key={task.id}><TaskRow task={task} subtasks={subtasks.filter(item=>item.task_id===task.id)} onComplete={()=>onComplete(task)} onEdit={onEdit} onDeleteSubtask={onDeleteSubtask} onAddSubtask={onAddSubtask} onToggleSubtask={onToggleSubtask}/><button className="icon-button danger-ghost" onClick={()=>onDelete(task.id)} title="Delete task" aria-label={`Delete $<UserText>{task.title}</UserText>`}><Trash2 size={15}/></button></div>)}</section>):<section className="panel task-group"><div className="empty-group">{range==="today"?"Nothing due today. Enjoy the clear runway, or check Upcoming.":range==="upcoming"?"No upcoming tasks.":"No tasks match your search."}</div></section>}</div>
    {subjects.length===0&&<p className="muted footnote">Tip: Add your subjects first to keep tasks organized by course.</p>}
  </>;
}
function SearchIcon(){return <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg>;}

function SubjectsPage({subjects,tasks,onAdd,onDelete}:{subjects:Subject[];tasks:Task[];onAdd:()=>void;onDelete:(id:string)=>void}){
 return <><PageHeading eyebrow="YOUR ACADEMIC SPACE" title="Subjects" description="Keep each course, its workload, and your progress in one place." action={<button className="button primary" onClick={onAdd}><Plus size={16}/> Add subject</button>}/>
  {subjects.length?<div className="subjects-grid">{subjects.map(s=>{const subjectTasks=tasks.filter(t=>t.subject_id===s.id&&t.status!=="cancelled");const done=subjectTasks.filter(t=>t.status==="completed").length;const pct=subjectTasks.length?done/subjectTasks.length*100:0;return <article className="subject-card" key={s.id}><div className="subject-card-top"><div className="subject-large-icon" style={{background:`${s.color}20`,color:s.color}}><BookOpen size={22}/></div><button className="icon-button subtle" onClick={()=>onDelete(s.id)}><Trash2 size={15}/></button></div><div className="subject-code">{s.code?<UserText>{s.code}</UserText>:"SUBJECT"}</div><h3><UserText>{s.name}</UserText></h3><p>{(s.instructor||s.semester)?<UserText>{s.instructor||s.semester}</UserText>:"Current semester"}</p><div className="subject-card-stats"><span>{subjectTasks.length} tasks</span><span>{done} completed</span></div><div className="thin-progress"><span style={{width:`${pct}%`,background:s.color}}/></div></article>;})}</div>:<EmptyState icon={BookOpen} title="Your academic space starts here" description="Add your courses to connect tasks, exams, and study sessions to the right subject." action={<button className="button primary" onClick={onAdd}><Plus size={15}/> Add your first subject</button>}/>}
 </>;
}

function Planner({tasks,settings,displayName,blocks,proposals,note,date,mode,dailySummaries,replanPreview,onGenerateReplan,onApplyReplan,applying,onDiscardReplan,onModeChange,onDateChange,onGenerate,onApply,onClear}:{tasks:Task[];settings:Settings;displayName:string;blocks:PlannedBlock[];proposals:ScheduleProposal[];note:string;date:string;mode:"day"|"week";dailySummaries:{date:string;plannedMinutes:number;sessionCount:number;unscheduledMinutes:number}[];replanPreview:MissedWorkReplan|null;onGenerateReplan:(days:1|7)=>void;onApplyReplan:()=>void;applying?:boolean;onDiscardReplan:()=>void;onModeChange:(mode:"day"|"week")=>void;onDateChange:(date:string)=>void;onGenerate:(date?:string)=>void;onApply:()=>void;onClear:()=>void}){
 const endDate=mode==="week"?dateAfter(date,6):date;
 const rangeBlocks=blocks.filter(b=>localDateKey(new Date(b.starts_at))>=date&&localDateKey(new Date(b.starts_at))<=endDate);
 const dayBlocks=rangeBlocks.filter(b=>localDateKey(new Date(b.starts_at))===date).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
 const planned=proposals.length?proposals:mode==="week"?rangeBlocks:dayBlocks;
 const dates=mode==="week"?Array.from({length:7},(_,i)=>dateAfter(date,i)):[date];
 const summaryByDay=new Map(dailySummaries.map(item=>[item.date,item]));
 const generatedPanelRef=useRef<HTMLElement|null>(null);
 const replanResultRef=useRef<HTMLDivElement|null>(null);
 const pendingResultScrollRef=useRef<"plan"|"replan"|null>(null);
 const planToastTimerRef=useRef<number|null>(null);
 const [planToast,setPlanToast]=useState<string|null>(null);
 const dismissPlanToast=useCallback(()=>{
   if(planToastTimerRef.current!==null){window.clearTimeout(planToastTimerRef.current);planToastTimerRef.current=null;}
   setPlanToast(null);
 },[]);
 const showPlanToast=useCallback((message:string)=>{
   if(planToastTimerRef.current!==null)window.clearTimeout(planToastTimerRef.current);
   setPlanToast(message);
   planToastTimerRef.current=window.setTimeout(()=>{planToastTimerRef.current=null;setPlanToast(null);},6000);
 },[]);
 useEffect(()=>()=>{if(planToastTimerRef.current!==null)window.clearTimeout(planToastTimerRef.current);},[]);
 const scrollToPlannerResult=useCallback((element:HTMLElement|null)=>{
   if(!element)return;
   const reduceMotion=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
   window.requestAnimationFrame(()=>element.scrollIntoView({behavior:reduceMotion?"auto":"smooth",block:"start"}));
 },[]);
 /* Only scroll/toast for a result the user just asked for: the pending flag
    is set by the Build/Replan buttons, so mounting Planner with an existing
    proposal, or discarding/applying one, never yanks the scroll position. */
 useEffect(()=>{
   if(pendingResultScrollRef.current!=="plan")return;
   pendingResultScrollRef.current=null;
   scrollToPlannerResult(generatedPanelRef.current);
   if(proposals.length)showPlanToast(planReadyLine(displayName,mode));
   else dismissPlanToast();
 },[proposals,note,mode,scrollToPlannerResult,showPlanToast,dismissPlanToast]);
 useEffect(()=>{
   if(pendingResultScrollRef.current!=="replan"||!replanPreview)return;
   pendingResultScrollRef.current=null;
   scrollToPlannerResult(replanResultRef.current);
   if(replanPreview.status==="ready")showPlanToast(planReadyLine(displayName,"day"));
   else dismissPlanToast();
 },[replanPreview,scrollToPlannerResult,showPlanToast,dismissPlanToast]);
 const handleGenerate=(nextDate?:string)=>{
   pendingResultScrollRef.current="plan";
   try{onGenerate(nextDate);}catch(error){pendingResultScrollRef.current=null;throw error;}
 };
 const handleGenerateReplan=(days:1|7)=>{
   pendingResultScrollRef.current="replan";
   try{onGenerateReplan(days);}catch(error){pendingResultScrollRef.current=null;throw error;}
 };
 return <>
  <div className="plan-toast-region" aria-live="polite" aria-atomic="true">
    {planToast&&<div className="plan-toast" role="status"><CheckCircle2 size={18}/><span>{planToast}</span><button type="button" className="plan-toast-dismiss" onClick={dismissPlanToast} aria-label="Dismiss plan ready message"><X size={16}/></button></div>}
  </div>
  <PageHeading eyebrow="PLAN WITH INTENTION" title="Study planner" description={plannerLine(displayName)} action={<button className="button primary" data-tour="planner-build" onClick={()=>handleGenerate(date)}><Sparkles size={16}/> Build {mode==="week"?"this week's":"this day's"} plan</button>}/>
  <div className="planner-command-bar">
    <div className="planning-mode-switch" role="group" aria-label="Planning horizon">
      <button className={mode==="day"?"selected":""} onClick={()=>onModeChange("day")}><Clock3 size={14}/> Day plan</button>
      <button className={mode==="week"?"selected":""} onClick={()=>onModeChange("week")}><CalendarDays size={14}/> Week plan</button>
    </div>
    <DateField className="planner-date-field" ariaLabel="Planning date" min={localDateKey()} value={date} onChange={value=>onDateChange(value||localDateKey())}/>
    {mode==="week"&&<span className="planner-range-label">{formatDate(date,{month:"short",day:"numeric"})} — {formatDate(endDate,{month:"short",day:"numeric",year:"numeric"})}</span>}
  </div>
  <div className="planner-date-strip" role="group" aria-label="Choose planning day">
    {plannerDateStrip(date).map(day=>{const d=new Date(`${day}T12:00:00`);return <button key={day} type="button" className={`planner-date-chip ${day===date?"selected":""} ${day===localDateKey()?"today":""}`} aria-pressed={day===date} aria-label={formatDate(day,{weekday:"long",month:"long",day:"numeric"})} onClick={()=>onDateChange(day)}><span>{new Intl.DateTimeFormat(languageLocale(storedLanguage()),{weekday:"narrow"}).format(d)}</span><strong>{d.getDate()}</strong>{day===localDateKey()&&<small>Today</small>}</button>;})}
  </div>
  <section className="panel missed-replan-panel">
    <div className="missed-replan-top">
      <div className="missed-replan-copy"><div className="eyebrow">RECOVER YOUR SCHEDULE</div><h2>Replan missed work</h2><p>Move unfinished overdue work into the time that remains. Your manual and locked events stay where they are.</p></div>
      <div className="missed-replan-buttons"><button className="button secondary" onClick={()=>handleGenerateReplan(1)}>Today</button><button className="button secondary" onClick={()=>handleGenerateReplan(7)}>Next 7 days</button></div>
    </div>
    {replanPreview&&replanPreview.status==="nothing_to_replan"&&<div className="replan-empty planner-scroll-target" ref={replanResultRef}><CheckCircle2 size={16}/> No missed, unfinished work was found. Your existing schedule has not changed.</div>}
    {replanPreview&&replanPreview.status==="ready"&&<div className="replan-preview-result planner-scroll-target" ref={replanResultRef}>
      <div className="replan-summary">
        <div><strong>{replanPreview.missedWork.length}</strong><span>Missed items</span></div>
        <div><strong>{replanPreview.movedCount}</strong><span>Sessions moved</span></div>
        <div><strong>{replanPreview.retainedCount}</strong><span>Sessions kept</span></div>
        <div><strong>{formatDuration(replanPreview.plannedMinutes)}</strong><span>Study time placed</span></div>
      </div>
      <div className="replan-preview-grid">
        <div className="replan-preview-list"><div className="eyebrow">WORK TO RECOVER</div>
          {replanPreview.missedWork.map(item=><div className="replan-line" key={item.kind+item.id}><strong><UserText>{item.title}</UserText></strong><span>{item.reason}</span></div>)}
          {replanPreview.newlyScheduled.map((item,index)=><div className="replan-line newly-scheduled" key={"new-"+item.kind+item.id+"-"+index}><strong><UserText>{item.title}</UserText></strong><span>New slot · {formatDate(item.startsAt,{month:"short",day:"numeric"})} · {formatTime(item.startsAt)}</span></div>)}
        </div>
        <div className="replan-preview-list"><div className="eyebrow">BEFORE → AFTER</div>
          {replanPreview.changes.map(item=><div className="replan-line" key={item.id}><strong><UserText>{item.title}</UserText></strong><span>{formatDate(item.fromStart,{month:"short",day:"numeric"})} {formatTime(item.fromStart)} → {item.status==="retained"?"Kept unchanged":item.toStart?formatDate(item.toStart,{month:"short",day:"numeric"})+" "+formatTime(item.toStart):"No replacement slot"}</span></div>)}
        </div>
      </div>
      {replanPreview.unscheduledWork.length>0&&<div className="replan-unscheduled"><strong>Still needs time</strong>{replanPreview.unscheduledWork.map(item=><span key={item.kind+item.id}><UserText>{item.title}</UserText> · {formatDuration(item.remainingMinutes)} remaining</span>)}</div>}
      <div className="proposal-actions"><button className="button secondary" onClick={onDiscardReplan}>Discard preview</button><button className="button primary" onClick={onApplyReplan} disabled={applying||!replanPreview.proposals.some(block=>block.block_type==="study")}><Check size={15}/> Apply replan</button></div>
    </div>}
  </section>
  <div className="planner-intro"><div className="planner-intro-icon"><Sparkles size={19}/></div><div><strong>{mode==="week"?"A balanced week, built around your real capacity.":"Your schedule, based on your real capacity."}</strong><span>{mode==="week"?"StudyFlow carries unfinished task and exam-topic time forward across the week, so one session is not planned twice.":"StudyFlow ranks unfinished work by urgency and importance, then places sessions around your existing commitments."}</span></div></div>
  <div className="planner-grid"><section className="panel planner-settings"><div className="panel-heading"><div><div className="eyebrow">YOUR CAPACITY</div><h2>Planning inputs</h2></div><div className="soft-icon"><Clock3 size={17}/></div></div><div className="capacity-stat"><span>Available window</span><strong>{settings.availability_start} – {settings.availability_end}</strong></div><div className="capacity-stat"><span>Daily study limit</span><strong>{formatDuration(settings.daily_goal_minutes)}</strong></div><div className="capacity-stat"><span>Focus session length</span><strong>{settings.preferred_session_minutes} minutes</strong></div><div className="capacity-stat"><span>Break between sessions</span><strong>{settings.short_break_minutes} minutes</strong></div><div className="capacity-note"><CheckCircle2 size={15}/> Locked and manually scheduled events are preserved.</div><button className="button secondary full" onClick={()=>handleGenerate(date)}>Recalculate {mode==="week"?"week":"day"} <ArrowRight size={15}/></button></section>
  <section className="panel generated-panel planner-scroll-target" ref={generatedPanelRef}><div className="panel-heading"><div><div className="eyebrow">{proposals.length?"PROPOSED SCHEDULE":mode==="week"?"WEEK AT A GLANCE":date===localDateKey()?"TODAY'S SCHEDULE":"SELECTED DAY"}</div><h2>{proposals.length?"Review your plan":mode==="week"?"Your seven-day rhythm":`${formatDate(date)} study blocks`}</h2></div><span className="toolbar-count">{planned.filter(b=>b.block_type==="study").length} study blocks</span></div>
   {note&&<div className="planner-note"><Sparkles size={15}/>{note}</div>}
   {planned.length?<div className="timeline planner-timeline">{dates.map(day=>{
     const items=planned.filter(b=>localDateKey(new Date(b.starts_at))===day).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
     const summary=summaryByDay.get(day);
     return <section className="planner-day-group" key={day}>
       <div className="planner-day-heading"><div><strong>{new Intl.DateTimeFormat(languageLocale(storedLanguage()),{weekday:"long"}).format(new Date(`${day}T12:00:00`))}</strong><span>{formatDate(day,{month:"short",day:"numeric"})}</span></div><small>{summary?`${formatDuration(summary.plannedMinutes)} · ${summary.sessionCount} sessions`:items.filter(b=>b.block_type==="study").length?`${items.filter(b=>b.block_type==="study").length} scheduled blocks`:"Open day"}</small></div>
       {items.length?items.map(b=>{const kind=plannerBlockKind(b,{proposed:proposals.length>0});return <div className="timeline-item" key={b.id}><div className="timeline-time">{formatTime(b.starts_at)}</div><div className={`timeline-rail ${b.block_type} kind-${kind}`}/><div className={`timeline-card ${b.block_type} kind-${kind}`}><div className="timeline-card-main"><strong><UserText>{b.title}</UserText></strong><span>{b.block_type==="break"?"Take a breath":tasks.find(t=>t.id===b.task_id)?.subject_name||"Study session"}</span></div><span className={`timeline-kind kind-${kind}`}>{PLANNER_KIND_LABELS[kind]}</span><span>{formatDuration((new Date(b.ends_at).getTime()-new Date(b.starts_at).getTime())/60000)}</span></div></div>;}):<div className="planner-day-empty">No study blocks planned for this day.</div>}
     </section>;
   })}</div>:<EmptyState icon={CalendarDays} title="Your study plan is waiting" description={mode==="week"?"Build a seven-day plan to spread unfinished tasks and exam preparation across the week.":"Build a plan to place focused sessions inside your available hours. Fixed events will be respected."} action={<button className="button primary" onClick={()=>handleGenerate(date)}><Sparkles size={15}/> Generate a plan</button>}/>}
   {proposals.length>0&&<div className="proposal-actions"><button className="button secondary" onClick={onClear}>Discard</button><button className="button primary" onClick={onApply} disabled={applying}><Check size={15}/> Apply this {mode==="week"?"week":"day"}'s plan</button></div>}
  </section></div>
  <section className="panel planner-workload"><div className="panel-heading"><div><div className="eyebrow">WORKLOAD</div><h2>Tasks waiting for attention</h2></div><span className="toolbar-count">{tasks.length} open</span></div>{tasks.length?tasks.slice(0,6).map(task=><div className="workload-row" key={task.id}><span className={`priority-dot ${task.priority}`}/><strong><UserText>{task.title}</UserText></strong><span>{task.subject_name?<UserText>{task.subject_name}</UserText>:task.category}</span><small>{formatDuration(Math.max(0,task.estimate_minutes-task.actual_minutes))} left</small></div>):<div className="compact-empty">No unfinished tasks to schedule.</div>}</section>
 </>;
}

function CalendarPage({blocks,lectures,onAddLecture}:{blocks:PlannedBlock[];lectures:Lecture[];onAddLecture:()=>void}){
 const today=new Date();const start=new Date(today);start.setDate(today.getDate()-((today.getDay()+6)%7));const days=Array.from({length:7},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return d;});
 return <><PageHeading eyebrow="YOUR WEEK AT A GLANCE" title="Calendar" description="See your classes and study blocks in one view." action={<button className="button primary" onClick={onAddLecture}><Plus size={16}/> Add lecture</button>}/><div className="week-strip">{days.map(d=><div className={`week-day ${localDateKey(d)===localDateKey()?"today":""}`} key={localDateKey(d)}><span>{new Intl.DateTimeFormat(languageLocale(storedLanguage()),{weekday:"short"}).format(d)}</span><strong>{d.getDate()}</strong><small>{localDateKey(d)===localDateKey()?"Today":""}</small></div>)}</div>
  <div className="calendar-layout"><section className="panel calendar-events"><div className="panel-heading"><div><div className="eyebrow">THIS WEEK</div><h2>Scheduled activity</h2></div><span className="toolbar-count">{blocks.length+lectures.length} items</span></div>
    {days.map((day)=>{const key=localDateKey(day);const dayBlocks=blocks.filter(b=>localDateKey(new Date(b.starts_at))===key);const dayLectures=lectures.filter(l=>l.weekday===day.getDay());if(!dayBlocks.length&&!dayLectures.length)return null;return <div className="calendar-day-group" key={key}><div className="calendar-day-label"><strong>{new Intl.DateTimeFormat(languageLocale(storedLanguage()),{weekday:"long"}).format(day)}</strong><span>{formatDate(key,{month:"short",day:"numeric"})}</span></div>{dayLectures.map(l=><div className="calendar-event lecture-event" key={l.id}><span className="event-line" style={{background:l.subject_color||"var(--mint)"}}/><div><strong><UserText>{l.title}</UserText></strong><span><UserText>{l.subject_name}</UserText> · {l.location?<UserText>{l.location}</UserText>:"Lecture"}</span></div><small>{l.start_time}–{l.end_time}</small></div>)}{dayBlocks.map(b=><div className={`calendar-event ${b.block_type}-event`} key={b.id}><span className="event-line"/><div><strong><UserText>{b.title}</UserText></strong><span>{b.subject_name?<UserText>{b.subject_name}</UserText>:(b.block_type==="break"?"Break":"Study session")}</span></div><small>{formatTime(b.starts_at)}–{formatTime(b.ends_at)}</small></div>)}</div>;})}
    {!blocks.length&&!lectures.length&&<EmptyState icon={CalendarDays} title="Your calendar is clear" description="Add your weekly lectures and create study plans to see your week take shape." action={<button className="button secondary" onClick={onAddLecture}><Plus size={14}/> Add a lecture</button>}/>}
  </section><aside className="panel calendar-legend"><h3>Calendar guide</h3><div><i className="legend-dot lecture"/> University lecture</div><div><i className="legend-dot study"/> Study session</div><div><i className="legend-dot break"/> Break</div><div className="calendar-tip"><Sparkles size={15}/><p>Tip: Add your regular classes once. The planner will keep study blocks away from them.</p></div></aside></div>
 </>;
}

function ExamsPage({exams,topics,onAdd,onAddTopic,onToggleTopic}:{exams:Exam[];topics:Record<string,ExamTopic[]>;onAdd:()=>void;onAddTopic:(examId:string)=>void;onToggleTopic:(topic:ExamTopic,completed:boolean)=>void}){
 return <><PageHeading eyebrow="PREPARE WITH A PLAN" title="Exams & deadlines" description="Break big academic milestones into smaller topics you can actually finish." action={<button className="button primary" onClick={onAdd}><Plus size={16}/> Add exam</button>}/>
  {exams.length?<div className="exam-list">{exams.map(exam=>{const days=daysUntil(exam.starts_at);const items=topics[exam.id]||[];const done=items.filter(topic=>topic.completed).length;const pct=items.length?done/items.length*100:0;return <div className="exam-card expanded" key={exam.id}><div className="exam-countdown"><strong>{Math.abs(days)}</strong><span>{days<0?"days ago":days===0?"today":"days left"}</span></div><div className="exam-info"><div className="exam-subject-label">{exam.subject_name?<UserText>{exam.subject_name}</UserText>:"GENERAL"}</div><h3><UserText>{exam.title}</UserText></h3><span>{formatDate(exam.starts_at,{weekday:"long",month:"long",day:"numeric",year:"numeric"})}</span><div className="exam-meta"><span>Difficulty {exam.difficulty}/5</span><span>Importance {exam.importance}/5</span><span>{formatDuration(exam.preparation_minutes)} prep estimate</span></div><div className="exam-topic-progress"><div><span>Topic preparation</span><strong>{done}/{items.length} completed</strong></div><div className="thin-progress"><span style={{width:`${pct}%`}}/></div></div>{items.map(topic=><label className="exam-topic-row" key={topic.id}><input type="checkbox" checked={!!topic.completed} onChange={e=>onToggleTopic(topic,e.target.checked)}/><span><UserText>{topic.title}</UserText></span><small>{formatDuration(topic.estimate_minutes)}</small></label>)}<button className="text-button add-topic-button" onClick={()=>onAddTopic(exam.id)}><Plus size={13}/> Add chapter or topic</button></div><div className={`exam-status ${days<0?"past":days<=3?"urgent":"upcoming"}`}>{days<0?"Past deadline":days<=3?"Coming up":"On the horizon"}</div></div>;})}</div>:<EmptyState icon={GraduationCap} title="No exams on the calendar yet" description="Add an exam date, then break your preparation into chapters and topics." action={<button className="button primary" onClick={onAdd}><Plus size={15}/> Add your first exam</button>}/>}
 </>;
}

function FocusPage({blocks,displayName,focus,remaining,tasks,sessions,todaySeconds,todaySessionCount,finishing,brainDumpCount,minimalMode,breakSuggestion,autoRestart,onToggleAutoRestart,onToggleMinimal,onAddBrainDump,onSaveResumePoint,onStart,onPause,onResume,onFinish,onDiscard,onDismissBreakSuggestion,onStartSuggestedBreak,onTask,onMode,onDuration}:{blocks:PlannedBlock[];displayName:string;focus:FocusState;remaining:number;tasks:Task[];sessions:FocusSession[];todaySeconds:number;todaySessionCount:number;finishing:boolean;brainDumpCount:number;minimalMode:boolean;breakSuggestion:{minutes:number;elapsedSeconds:number}|null;autoRestart:boolean;onToggleAutoRestart:(enabled:boolean)=>void;onToggleMinimal:()=>void;onAddBrainDump:(content:string)=>Promise<void>;onSaveResumePoint:(taskId:string,note:string)=>Promise<void>;onStart:()=>void;onPause:()=>void;onResume:()=>void;onFinish:()=>void;onDiscard:()=>void;onDismissBreakSuggestion:()=>void;onStartSuggestedBreak:(minutes:number)=>void;onTask:(id:string)=>void;onMode:(mode:string)=>void;onDuration:(minutes:number)=>void}){
 const elapsed=focus.elapsedSeconds;
 const isFlowtime=focus.mode==="flowtime";
 const sessionComplete=isFocusSessionComplete(focus);
 const primaryAction=focusPrimaryAction(focus);
 const pct=isFlowtime?(elapsed%3600)/3600*100:Math.min(100,elapsed/focus.targetSeconds*100);
 const task=tasks.find(t=>t.id===focus.taskId);
 const recent=sessions.filter(s=>["pomodoro","deep","flowtime"].includes(s.mode)).slice(0,4);
 const [soundOn,setSoundOn]=useState(false);
 const [brainDumpOpen,setBrainDumpOpen]=useState(false);
 const [brainDraft,setBrainDraft]=useState("");
 const [brainSaving,setBrainSaving]=useState(false);
 const [brainDumpError,setBrainDumpError]=useState("");
 const [resumeDraft,setResumeDraft]=useState(task?.resume_point||"");
 const [resumeSaving,setResumeSaving]=useState(false);
 const [resumeError,setResumeError]=useState("");
 const [suggestedBreakMinutes,setSuggestedBreakMinutes]=useState(breakSuggestion?.minutes||5);
 const [miniTimerOpen,setMiniTimerOpen]=useState(false);
 const [customDurationOpen,setCustomDurationOpen]=useState(false);
 const [showAllFocusTasks,setShowAllFocusTasks]=useState(false);
 const focusTaskGroups=groupFocusTasks(tasks,localDateKey(),blocks);
 const todayFocusTasks=focusTaskGroups.find(g=>g.label==="Today's tasks")?.tasks||[];
 const pickerTasks=showAllFocusTasks?focusTaskGroups.flatMap(g=>g.tasks.map(t=>({task:t,group:g.label as string|undefined}))):(todayFocusTasks.length?todayFocusTasks:tasks.slice().sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)))).map(t=>({task:t,group:undefined as string|undefined}));
 const focusTaskOptions=[{value:"",label:"No task",sublabel:"Focus without a linked task"},...(task&&!pickerTasks.some(x=>x.task.id===task.id)?[{value:task.id,label:task.title,sublabel:task.subject_name||undefined,noTranslate:true,group:undefined as string|undefined}]:[]),...pickerTasks.map(({task:t,group})=>({value:t.id,label:t.title,sublabel:t.subject_name||undefined,noTranslate:true,group}))];
 const seeAllButton=tasks.length>todayFocusTasks.length?<button type="button" className="focus-see-all-tasks" onClick={()=>setShowAllFocusTasks(v=>!v)} aria-expanded={showAllFocusTasks}>{showAllFocusTasks?"Show today's tasks":"See all tasks"}</button>:null;
 const [customDurationValue,setCustomDurationValue]=useState("");
 const [customDurationError,setCustomDurationError]=useState("");
 const focusMinutes=Math.round(focus.targetSeconds/60);
 const customDurationSelected=customDurationOpen||!isPresetDurationMinutes(focusMinutes);
 function openCustomDuration(){setCustomDurationValue(isPresetDurationMinutes(focusMinutes)?"":String(focusMinutes));setCustomDurationError("");setCustomDurationOpen(true);}
 function applyCustomDuration(){const result=validateCustomDurationMinutes(customDurationValue);if(!result.ok){setCustomDurationError(result.error);return;}setCustomDurationError("");onDuration(result.minutes);}
 const [miniTranslatorOpen,setMiniTranslatorOpen]=useState(false);
 const [miniTimerPos,setMiniTimerPos]=useState<{x:number;y:number}>(()=>parseWidgetPos(localStorage.getItem("studyflow-mini-timer-pos"),{x:16,y:16},{width:window.innerWidth,height:window.innerHeight,widgetWidth:190,widgetHeight:190}));
 const [miniTranslatorPos,setMiniTranslatorPos]=useState<{x:number;y:number}>(()=>parseWidgetPos(localStorage.getItem("studyflow-mini-translator-pos"),{x:16,y:216},{width:window.innerWidth,height:window.innerHeight,widgetWidth:330,widgetHeight:320}));
 const [miniTimerSize,setMiniTimerSize]=useState(()=>parseMiniSize(localStorage.getItem(miniSizeStorageKey("timer")),"timer"));
 const [miniTranslatorSize,setMiniTranslatorSize]=useState(()=>parseMiniSize(localStorage.getItem(miniSizeStorageKey("translator")),"translator"));
 const miniDragRef=useRef<{kind:"timer"|"translator";dx:number;dy:number}|null>(null);
 const miniResizeRef=useRef<{kind:"timer"|"translator";startX:number;startY:number;start:{width:number;height:number}}|null>(null);
 function applyMiniSize(kind:"timer"|"translator",next:{width:number;height:number}){try{localStorage.setItem(miniSizeStorageKey(kind),JSON.stringify(next));}catch{}if(kind==="timer")setMiniTimerSize(next);else setMiniTranslatorSize(next);}
 function onMiniResizeDown(kind:"timer"|"translator"){return(event:ReactPointerEvent)=>{event.preventDefault();event.stopPropagation();miniResizeRef.current={kind,startX:event.clientX,startY:event.clientY,start:kind==="timer"?miniTimerSize:miniTranslatorSize};(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);};}
 function onMiniResizeMove(event:ReactPointerEvent){const r=miniResizeRef.current;if(!r)return;const next=resizeMiniSize(r.kind,r.start,event.clientX-r.startX,event.clientY-r.startY);if(r.kind==="timer")setMiniTimerSize(next);else setMiniTranslatorSize(next);}
 function onMiniResizeUp(event:ReactPointerEvent){const r=miniResizeRef.current;if(!r)return;miniResizeRef.current=null;applyMiniSize(r.kind,resizeMiniSize(r.kind,r.start,event.clientX-r.startX,event.clientY-r.startY));}
 const miniSizePresets=(kind:"timer"|"translator",size:{width:number;height:number})=><span className="mini-size-presets" role="group" aria-label="Mini size">{MINI_SIZE_PRESETS[kind].map(preset=><button key={preset.id} type="button" className={size.width===preset.width&&size.height===preset.height?"selected":""} aria-label={`Size ${preset.id}`} aria-pressed={size.width===preset.width&&size.height===preset.height} onClick={()=>applyMiniSize(kind,{width:preset.width,height:preset.height})} onPointerDown={event=>event.stopPropagation()}>{preset.id}</button>)}</span>;
 const miniResizeHandle=(kind:"timer"|"translator")=><button type="button" className="mini-resize-handle" aria-label={`Resize mini ${kind}`} title="Drag to resize" onPointerDown={onMiniResizeDown(kind)} onPointerMove={onMiniResizeMove} onPointerUp={onMiniResizeUp} onPointerCancel={onMiniResizeUp}><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M11 1 1 11M11 6 6 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none"/></svg></button>;
 const [nativeMiniOpen,setNativeMiniOpen]=useState(false);
 useEffect(()=>{
   // A mini closed from its own button tells Rust, which tells us: keep
   // the toggle's pressed state honest instead of waiting for next click.
   let unlisten:(()=>void)|undefined;let cancelled=false;
   void import("@tauri-apps/api/event").then(async({listen})=>{
     const un=await listen("mini-window-closed",()=>setNativeMiniOpen(false));
     if(cancelled)un();else unlisten=un;
   }).catch(()=>undefined);
   return()=>{cancelled=true;unlisten?.();};
 },[]);
 async function toggleMini(){
   // Desktop: native always-on-top windows that survive minimizing the app.
   // Android/web: native windows are unavailable, fall back to in-app panels.
   try{
     const {invoke}=await import("@tauri-apps/api/core");
     const open=await invoke<boolean>("toggle_mini_windows");
     setNativeMiniOpen(open);
     setMiniTimerOpen(false);setMiniTranslatorOpen(false);
     return;
   }catch{/* fall through to in-app widgets */}
   const next=toggleMiniWidgets(miniTimerOpen,miniTranslatorOpen);setMiniTimerOpen(next.timerOpen);setMiniTranslatorOpen(next.translatorOpen);
 }
 function onMiniPointerDown(kind:"timer"|"translator"){return(event:ReactPointerEvent)=>{const pos=kind==="timer"?miniTimerPos:miniTranslatorPos;miniDragRef.current={kind,dx:event.clientX-pos.x,dy:event.clientY-pos.y};(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);};}
 function onMiniPointerMove(event:ReactPointerEvent){const drag=miniDragRef.current;if(!drag)return;const size=drag.kind==="timer"?{w:miniTimerSize.width,h:miniTimerSize.height}:{w:Math.min(miniTranslatorSize.width,window.innerWidth-16),h:miniTranslatorSize.height};const next=clampWidgetPos(event.clientX-drag.dx,event.clientY-drag.dy,size.w,size.h,window.innerWidth,window.innerHeight);if(drag.kind==="timer")setMiniTimerPos(next);else setMiniTranslatorPos(next);}
 function onMiniPointerUp(){const drag=miniDragRef.current;if(!drag)return;miniDragRef.current=null;const save=(key:string)=>(pos:{x:number;y:number})=>{try{localStorage.setItem(key,JSON.stringify(pos));}catch{}return pos;};if(drag.kind==="timer")setMiniTimerPos(save("studyflow-mini-timer-pos"));else setMiniTranslatorPos(save("studyflow-mini-translator-pos"));}
 useEffect(()=>{setSuggestedBreakMinutes(breakSuggestion?.minutes||5);},[breakSuggestion]);
 useEffect(()=>{setResumeDraft(task?.resume_point||"");setResumeError("");},[focus.taskId,task?.resume_point]);
 async function captureBrainDump(event:FormEvent<HTMLFormElement>){
   event.preventDefault();
   if(!brainDraft.trim()||brainSaving)return;
   setBrainSaving(true);
   setBrainDumpError("");
   try{await onAddBrainDump(brainDraft.trim());setBrainDraft("");setBrainDumpOpen(false);}
   catch(error){setBrainDumpError(error instanceof Error?error.message:"Could not save this thought.");}
   finally{setBrainSaving(false);}
 }
 async function saveFocusResumePoint(event:FormEvent<HTMLFormElement>){
   event.preventDefault();
   if(!task||resumeSaving)return;
   setResumeSaving(true);
   setResumeError("");
   try{await onSaveResumePoint(task.id,resumeDraft.trim());}
   catch(error){setResumeError(error instanceof Error?error.message:"Could not save this stopping point.");}
   finally{setResumeSaving(false);}
 }
 return <>{minimalMode?<div className="focus-minimal-heading"><div className="focus-minimal-brand"><img className="focus-minimal-mark" src={STUDYFLOW_LOGO} alt="StudyFlow logo"/><div><strong>StudyFlow</strong><span>MINIMAL FOCUS</span></div></div><span className="focus-heading-actions"><button type="button" className="button secondary small" onClick={toggleMini} aria-pressed={nativeMiniOpen||miniTimerOpen||miniTranslatorOpen}><PictureInPicture2 size={15}/> Mini timer</button><button type="button" className="button secondary small" onClick={onToggleMinimal} aria-label="Exit minimal focus mode"><Minimize2 size={15}/> Exit focus <kbd>Esc</kbd></button></span></div>:<PageHeading eyebrow="MAKE SPACE TO THINK" title="Focus room" description="A calmer place to do meaningful work. Choose your rhythm, set the atmosphere, and begin." action={<span className="focus-heading-actions"><button type="button" className="button secondary small" onClick={toggleMini} aria-pressed={nativeMiniOpen||miniTimerOpen||miniTranslatorOpen}><PictureInPicture2 size={15}/> Mini timer</button><button type="button" className="button secondary small" onClick={onToggleMinimal} aria-pressed={minimalMode}><Maximize2 size={15}/> Minimal focus</button></span>}/>}
  <div className="focus-layout"><div className="focus-main"><section className={`focus-console mode-${focus.mode} ${focus.running?"focus-active":""} ${sessionComplete?"session-complete":""} ${soundOn?"sound-active":""}`}>
   {!minimalMode&&<div className="focus-room-topline"><span><span className={`focus-live-dot ${focus.running?"live":""}`}/>{focus.running?"SESSION IN PROGRESS":"YOUR PERSONAL FOCUS SPACE"}</span><span>{soundOn?"AMBIENCE ON":"QUIET MODE"}</span></div>}
   {!minimalMode&&<div className="focus-mode-switch" role="group" aria-label="Session mode" data-tour="focus-modes">{[{id:"pomodoro",label:"Pomodoro"},{id:"deep",label:"Deep work"},{id:"flowtime",label:"Flowtime"},{id:"short",label:"Short break"},{id:"long",label:"Long break"}].map(m=><button key={m.id} className={focus.mode===m.id?"selected":""} onClick={()=>onMode(m.id)} disabled={focus.running||focus.elapsedSeconds>0}>{m.label}</button>)}</div>}
   {!minimalMode&&isFlowtime&&<div className="flowtime-mode-hint"><Clock3 size={14}/> Open-ended focus · no countdown or automatic stop</div>}
   {!minimalMode&&(focus.mode==="pomodoro"||focus.mode==="deep")&&<><div className="focus-duration-picker" role="group" aria-label="Session length" data-tour="focus-lengths"><span>SESSION LENGTH</span>{FOCUS_DURATION_PRESETS.map(minutes=><button key={minutes} className={!customDurationSelected&&focus.targetSeconds===minutes*60?"selected":""} onClick={()=>{setCustomDurationOpen(false);setCustomDurationError("");onDuration(minutes);}} disabled={focus.running||focus.elapsedSeconds>0}>{minutes}<small>min</small></button>)}<button className={customDurationSelected?"selected":""} onClick={openCustomDuration} disabled={focus.running||focus.elapsedSeconds>0} aria-expanded={customDurationOpen}>Custom{!isPresetDurationMinutes(focusMinutes)&&<small>{focusMinutes} min</small>}</button></div>{customDurationOpen&&<div className="focus-custom-duration"><label htmlFor="custom-duration-minutes">Minutes</label><input id="custom-duration-minutes" type="number" inputMode="numeric" min={1} max={480} step={1} autoFocus value={customDurationValue} onChange={event=>{setCustomDurationValue(event.target.value);setCustomDurationError("");}} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();applyCustomDuration();}}} placeholder="e.g. 90" aria-invalid={Boolean(customDurationError)}/><button type="button" className="button primary small" onClick={applyCustomDuration} disabled={focus.running||focus.elapsedSeconds>0}>Set length</button>{customDurationError&&<span className="focus-custom-error" role="alert">{customDurationError}</span>}</div>}</>}
   {!isFlowtime&&focus.mode!=="short"&&focus.mode!=="long"&&<label className="focus-auto-restart"><span><strong>Auto-restart session</strong><small>When the timer ends, the completion sound plays, then the next session starts after a 5-second countdown you can cancel.</small></span><button type="button" role="switch" aria-checked={autoRestart} aria-label="Auto-restart session" className={`focus-auto-restart-switch ${autoRestart?"on":""}`} onClick={()=>onToggleAutoRestart(!autoRestart)}><span/></button></label>}
   {breakSuggestion!==null&&<div className="flowtime-break-suggestion"><div className="flowtime-break-copy"><strong dir="auto">{firstName(displayName)?`Nice work, ${firstName(displayName)}. Take a breather?`:"Nice work. Take a breather?"}</strong><span>You focused for {formatClock(breakSuggestion.elapsedSeconds)}. A short reset can help you return fresh.</span></div><div className="flowtime-break-length"><span>Break length</span><SelectField ariaLabel="Break length" value={String(suggestedBreakMinutes)} onChange={value=>setSuggestedBreakMinutes(Number(value))} options={[5,10,15,20].map(minutes=>({value:String(minutes),label:`${minutes} minutes`}))}/></div><button className="button primary small" onClick={()=>onStartSuggestedBreak(suggestedBreakMinutes)}>Start break</button><button className="button ghost small" onClick={onDismissBreakSuggestion}>Not now</button></div>}
   {focus.needsRecovery&&<div className="recovery-banner"><AlarmClock size={16}/><div><strong>Session interrupted</strong><span>Your verified focus time is {formatClock(elapsed)}. {focus.recoveryGapSeconds?`An additional ${formatClock(focus.recoveryGapSeconds)} could not be verified because the app may have been closed or Windows was asleep. `:""}Resume from here or save the partial session.</span></div><button onClick={onDiscard} disabled={finishing} aria-label="Dismiss"><X size={16}/></button></div>}
   <div className="timer-stage" data-tour="focus-timer"><div className="timer-aura"/><div className="timer-halo halo-one"/><div className="timer-halo halo-two"/><svg className="timer-svg" viewBox="0 0 300 300"><circle cx="150" cy="150" r="132" className="timer-track"/><circle cx="150" cy="150" r="132" className="timer-progress" style={{strokeDasharray:829,strokeDashoffset:829*(1-pct/100)}}/></svg><div className="timer-center"><span className="timer-state">{focus.running?"IN THE ZONE":sessionComplete?"SESSION COMPLETE":focus.elapsedSeconds>0?"SESSION PAUSED":"READY WHEN YOU ARE"}</span><strong>{formatClock(remaining)}</strong><span>{isFlowtime?"FLOWTIME · ELAPSED":focus.mode==="pomodoro"?"FOCUS SESSION":focus.mode==="deep"?"DEEP WORK":focus.mode==="short"?"SHORT BREAK":"LONG BREAK"}</span></div></div>
   <p className="focus-encouragement" dir="auto" aria-live="polite">{focusLine(displayName,sessionComplete?"complete":focus.running?"running":focus.elapsedSeconds>0?"paused":"idle",localDateKey())}</p>
   {minimalMode?<div className="focus-minimal-task"><span>FOCUSING ON</span>{task?<><strong><UserText>{task.title}</UserText></strong>{task.subject_name&&<small><UserText>{task.subject_name}</UserText></small>}</>:<SelectField className="select-field-center" ariaLabel="Choose a task" placeholder="Choose a task (optional)" value={focus.taskId} onChange={onTask} disabled={focus.running||focus.elapsedSeconds>0} options={focusTaskOptions}/>}{seeAllButton}</div>:<div className="timer-task-select"><label>FOCUSING ON</label><SelectField className="select-field-center" ariaLabel="Choose a task" placeholder="Choose a task (optional)" value={focus.taskId} onChange={onTask} disabled={focus.running||focus.elapsedSeconds>0} options={focusTaskOptions}/>{seeAllButton}<span>{task?.subject_name?<UserText>{task.subject_name}</UserText>:"A session can be meaningful even without a linked task."}</span></div>}
   <div className="timer-actions">{primaryAction==="pause"?<button className="button primary large" onClick={onPause} disabled={finishing} aria-label="Pause session"><span className="pause-icon">Ⅱ</span> Pause session</button>:primaryAction==="finish"?<button className="button primary large" onClick={onFinish} disabled={finishing}><Check size={17}/> {finishing?"Saving…":"Finish session"}</button>:primaryAction==="resume"?<button className="button primary large" onClick={onResume} disabled={finishing} aria-label="Resume session"><ArrowRight size={17}/> Resume session</button>:<button className="button primary large" onClick={onStart} disabled={finishing}><Zap size={17}/> Start focusing</button>}{focus.elapsedSeconds>0&&primaryAction!=="finish"&&<button className="button ghost" onClick={onFinish} disabled={finishing}><Check size={16}/> Finish session</button>}{focus.elapsedSeconds>0&&<button className="button ghost" onClick={onDiscard} disabled={finishing} aria-label="Discard session"><X size={16}/></button>}</div>
   {task&&<form className="focus-resume-point" onSubmit={saveFocusResumePoint}>
    <label htmlFor="focus-resume-note">Where did you stop?</label>
    <textarea id="focus-resume-note" maxLength={1000} rows={2} value={resumeDraft} onChange={event=>setResumeDraft(event.target.value)} placeholder="e.g. Page 42 — finished EPON types, next: compare GPON."/>
    <div className="focus-resume-footer"><span>{resumeDraft.length}/1000 · Saved on this device</span><button type="submit" className="button secondary small" disabled={resumeSaving}>{resumeSaving?"Saving…":"Save stopping point"}</button></div>
    {resumeError&&<div className="inline-error-message error" role="status">{resumeError}</div>}
   </form>}
   <div className={`focus-brain-dump ${brainDumpOpen?"expanded":""}`}>
    <button type="button" className="brain-dump-toggle" onClick={()=>setBrainDumpOpen(value=>!value)} aria-expanded={brainDumpOpen}>
      <MessageSquare size={15}/> Brain Dump <span>Capture a thought without leaving focus</span>{brainDumpCount>0&&<strong>{brainDumpCount}</strong>}
    </button>
    {brainDumpOpen&&<form className="brain-dump-capture" onSubmit={captureBrainDump}>
      <input autoFocus maxLength={2000} value={brainDraft} onChange={event=>setBrainDraft(event.target.value)} placeholder="Something popped into your head? Save it here…"/>
      <button className="button secondary small" type="submit" disabled={!brainDraft.trim()||brainSaving}>{brainSaving?"Saving…":"Save thought"}</button>
    </form>}{brainDumpError&&<div className="inline-error-message error" role="status">{brainDumpError}</div>}
  </div>
  {!minimalMode&&<div className="focus-reassurance"><ShieldIcon/> Your progress is saved locally when you finish the session.</div>}
  </section>
  {!minimalMode&&<div className="focus-under-timer">
   <div className="panel session-summary"><div className="eyebrow">TODAY'S FOCUS</div><h3>{formatDuration(Math.floor(todaySeconds/60))}</h3><span>Recorded focus time</span><div className="session-divider"/><div className="session-detail"><span>Sessions completed</span><strong>{todaySessionCount}</strong></div></div>
   <div className="panel recent-sessions"><div className="panel-heading"><div><div className="eyebrow">YOUR HISTORY</div><h3>Recent sessions</h3></div><Clock3 size={16}/></div>{recent.length?recent.map(s=><div className="recent-session-row" key={s.id}><div className="session-bullet"><Check size={13}/></div><div><strong><UserText>{s.task_title||s.mode}</UserText></strong><span>{formatTime(s.started_at)} · {s.subject_name?<UserText>{s.subject_name}</UserText>:"Focus"}</span></div><small>{formatDuration(Math.round(s.elapsed_seconds/60))}</small></div>):<div className="compact-empty">Your completed sessions will show here.</div>}</div>
  </div>}
  </div>
  <aside className="focus-side">
   {!minimalMode&&<><FocusTranslator/><FocusAmbience onPlayingChange={setSoundOn}/></>}{minimalMode&&<FocusAmbience onPlayingChange={setSoundOn}/>}
  </aside>
</div>
  {miniTimerOpen&&<div className="mini-timer-widget" role="dialog" aria-label="Mini focus timer" style={{left:miniTimerPos.x,top:miniTimerPos.y,width:miniTimerSize.width,height:miniTimerSize.height}} onPointerDown={onMiniPointerDown("timer")} onPointerMove={onMiniPointerMove} onPointerUp={onMiniPointerUp} onPointerCancel={onMiniPointerUp}>
   <button type="button" className="mini-widget-close" aria-label="Close mini timer" onClick={()=>setMiniTimerOpen(false)} onPointerDown={event=>event.stopPropagation()}><X size={13}/></button>
   <span className="mini-timer-presets">{miniSizePresets("timer",miniTimerSize)}</span>{miniResizeHandle("timer")}
   <div className="timer-stage mini-timer-stage"><div className="timer-aura"/><div className="timer-halo halo-one"/><svg className="timer-svg" viewBox="0 0 300 300"><circle cx="150" cy="150" r="132" className="timer-track"/><circle cx="150" cy="150" r="132" className="timer-progress" style={{strokeDasharray:829,strokeDashoffset:829*(1-pct/100)}}/></svg><div className="timer-center mini-timer-center"><span className="timer-state">{focus.running?"IN THE ZONE":sessionComplete?"COMPLETE":focus.elapsedSeconds>0?"PAUSED":"READY"}</span><strong>{formatClock(remaining)}</strong><span>{isFlowtime?"FLOWTIME":focus.mode==="pomodoro"?"FOCUS":focus.mode==="deep"?"DEEP WORK":focus.mode==="short"?"SHORT BREAK":"LONG BREAK"}</span></div></div>
   <button type="button" className="mini-timer-toggle" aria-label={focus.running?"Pause timer":focus.elapsedSeconds>0?"Resume timer":"Start timer"} title={focus.running?"Pause timer":focus.elapsedSeconds>0?"Resume timer":"Start timer"} aria-pressed={focus.running} disabled={sessionComplete||finishing} onClick={()=>{if(focus.running)onPause();else if(focus.elapsedSeconds>0)onResume();else onStart();}} onPointerDown={event=>event.stopPropagation()}>{focus.running?<Pause size={16}/>:<Play size={16}/>}</button>
  </div>}
  {miniTranslatorOpen&&<div className="mini-translator-widget" role="dialog" aria-label="Mini translator" style={{left:miniTranslatorPos.x,top:miniTranslatorPos.y,width:Math.min(miniTranslatorSize.width,window.innerWidth-16),height:miniTranslatorSize.height}}>
   <div className="mini-widget-head" onPointerDown={onMiniPointerDown("translator")} onPointerMove={onMiniPointerMove} onPointerUp={onMiniPointerUp} onPointerCancel={onMiniPointerUp}>
    <GripHorizontal size={15}/><strong>Translator</strong><span>Drag to move</span>{miniSizePresets("translator",miniTranslatorSize)}
    <button type="button" aria-label="Close mini translator" onClick={()=>setMiniTranslatorOpen(false)} onPointerDown={event=>event.stopPropagation()}><X size={15}/></button>
   </div>
   <FocusTranslator compact/>{miniResizeHandle("translator")}
  </div>}
 </>;
}

function ShieldIcon(){return <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 3 20 6v5c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V6z"/><path d="m9 12 2 2 4-4"/></svg>;}


function StatisticsPage({analytics,exams,studyDays,studyRhythm,markers,onSaveMarker,onDeleteMarker}:{analytics:Awaited<ReturnType<typeof getAnalytics>>|null;exams:Exam[];studyDays:{date:string;seconds:number}[];studyRhythm:StudyRhythmResult;markers:{date:string;day_type:"rest"|"exception";note:string}[];onSaveMarker:(date:string,dayType:"rest"|"exception",note:string)=>void;onDeleteMarker:(date:string)=>void}){
 const totalHours=(analytics?.totalSeconds||0)/3600;const completion=analytics?.totalTasks?analytics.completedTasks/analytics.totalTasks*100:0;const maxDaily=Math.max(1,...(analytics?.daily.map(x=>x.seconds)||[0]));
 const [selectedDate,setSelectedDate]=useState(localDateKey());const [markerType,setMarkerType]=useState<"rest"|"exception">("rest");const [markerNote,setMarkerNote]=useState("");
 const [balanceRange,setBalanceRange]=useState<"week"|"all">("week");
 const selectedMarker=markers.find(marker=>marker.date===selectedDate)||null;
 const selectedDay=studyRhythm.calendar.find(day=>day.date===selectedDate)||null;
 const selectedHasStudy=selectedDay?.status==="study";
 useEffect(()=>{setMarkerType(selectedMarker?.day_type||"rest");setMarkerNote(selectedMarker?.note||"");},[selectedDate,selectedMarker?.day_type,selectedMarker?.note]);
 const statusLabel=(status:string)=>status==="study"?"Study day":status==="rest"?"Planned rest":status==="exception"?"Exception day":status==="upcoming"?"Upcoming":status==="today_open"?"Today open":"Missed";
 const today=localDateKey();
 const examRows=useMemo(()=>exams.map(exam=>({id:exam.id,title:exam.title,subjectId:exam.subject_id,subjectName:exam.subject_name||null,color:exam.subject_color,startsAt:exam.starts_at})),[exams]);
 const insights=useMemo(()=>analytics?buildInsights({today,daily:analytics.daily84,hourly:analytics.hourly,bySubjectWeek:analytics.bySubjectWeek,bySubjectAll:analytics.bySubject,exams:examRows,studyDays}):[],[analytics,examRows,studyDays,today]);
 const heatmap=useMemo(()=>buildHeatmap(analytics?.daily84||[],today),[analytics,today]);
 const weekly=useMemo(()=>weeklyComparison(analytics?.daily84||[],today),[analytics,today]);
 const balance=useMemo(()=>subjectBalance(balanceRange==="week"?analytics?.bySubjectWeek||[]:analytics?.bySubject||[]),[analytics,balanceRange]);
 const countdowns=useMemo(()=>examCountdowns(examRows,analytics?.bySubject||[],today),[analytics,examRows,today]);
 const records=useMemo(()=>({longestSession:analytics?.longestSession||{seconds:0,day:null},best:bestDay(analytics?.daily84||[]),streak:longestStreak(studyDays,markers)}),[analytics,studyDays,markers]);
 const insightIcon=(kind:string)=>kind==="warning"?<AlarmClock size={17}/>:kind==="trend"?<TrendingUp size={17}/>:kind==="window"?<Sun size={17}/>:kind==="rhythm"?<Flame size={17}/>:<Sparkles size={17}/>;
 const changeBadge=(value:number|null)=>value===null?<span className="change-badge new">new</span>:Math.abs(value)<0.5?<span className="change-badge flat"><Minus size={12}/> 0%</span>:<span className={"change-badge "+(value>0?"up":"down")}>{value>0?<ArrowUp size={12}/>:<ArrowDown size={12}/>} {Math.abs(Math.round(value))}%</span>;
 const donutTotal=balance.reduce((sum,row)=>sum+row.seconds,0);
 let donutOffset=25;
 const donutSegments=balance.map(row=>{const pct=donutTotal?row.seconds/donutTotal*100:0;const segment={...row,pct,offset:donutOffset};donutOffset-=pct;return segment;});
 return <><PageHeading eyebrow="MEASURE WHAT MATTERS" title="Your progress" description="Use the data to understand your habits, not to judge your day."/>
  <div className="metrics-grid stats-metrics" data-tour="statistics-overview"><Metric label="Total focus time" value={totalHours.toFixed(1)+"h"} detail="All recorded sessions" icon={Clock3}/><Metric label="Tasks completed" value={String(analytics?.completedTasks||0)} detail={"Out of "+(analytics?.totalTasks||0)+" tasks"} icon={CheckCircle2} accent="violet"/><Metric label="Completion rate" value={Math.round(completion)+"%"} detail="Across all tasks" icon={TrendingUp} accent="blue"/><Metric label="Focus sessions" value={String(analytics?.totalSessions??0)} detail="Recorded sessions" icon={Activity} accent="amber"/></div>
  <section className="panel insights-panel">
   <div className="panel-heading"><div><div className="eyebrow">SMART INSIGHTS</div><h2>What your data says</h2></div><Sparkles size={17}/></div>
   {insights.length?<div className="insights-grid">{insights.map(insight=><article key={insight.id} className={"insight-card kind-"+insight.kind}><div className="insight-card-icon">{insightIcon(insight.kind)}</div><div><strong>{insight.title}</strong><span>{insight.text}</span></div></article>)}</div>
   :<div className="compact-empty insights-empty">Study a few sessions to unlock insights — patterns like your best focus window and subject balance will appear here, computed only from your real recorded sessions.</div>}
  </section>
  <div className="stats-grid">
   <section className="panel heatmap-panel">
    <div className="panel-heading"><div><div className="eyebrow">LAST 12 WEEKS</div><h2>Focus rhythm map</h2></div><span className="chart-unit">{formatDuration(Math.round(heatmap.totalSeconds/60))} recorded</span></div>
    <div className="heatmap-scroll"><div className="heatmap" role="img" aria-label={"Focus minutes per day for the last 12 weeks. Total "+formatDuration(Math.round(heatmap.totalSeconds/60))+"."}>
     {heatmap.weeks.map((column,ci)=><div className="heatmap-column" key={ci}>{column.map((cell,ri)=>cell?<span key={ri} className={"heatmap-cell level-"+cell.level+(cell.isToday?" today":"")} title={formatDate(cell.day,{weekday:"long",month:"short",day:"numeric"})+": "+(cell.seconds?formatDuration(Math.round(cell.seconds/60))+" · "+cell.sessions+" session"+(cell.sessions===1?"":"s"):"no focus recorded")}/>:<span key={ri} className="heatmap-cell future"/>)}</div>)}
    </div></div>
    <div className="heatmap-legend"><span>Less</span><i className="level-0"/><i className="level-1"/><i className="level-2"/><i className="level-3"/><i className="level-4"/><span>More</span><span className="heatmap-today-key">outlined = today</span></div>
   </section>
   <section className="panel weekly-panel">
    <div className="panel-heading"><div><div className="eyebrow">LAST 7 DAYS VS BEFORE</div><h2>Weekly comparison</h2></div>{weekly.changes.seconds!==null&&weekly.changes.seconds<-0.5?<TrendingDown size={17}/>:<TrendingUp size={17}/>}</div>
    <div className="weekly-rows">
     <div className="weekly-row"><span>Focus time</span><strong>{formatDuration(Math.round(weekly.thisWeek.seconds/60))}</strong><small>vs {formatDuration(Math.round(weekly.lastWeek.seconds/60))}</small>{changeBadge(weekly.changes.seconds)}</div>
     <div className="weekly-row"><span>Sessions</span><strong>{weekly.thisWeek.sessions}</strong><small>vs {weekly.lastWeek.sessions}</small>{changeBadge(weekly.changes.sessions)}</div>
     <div className="weekly-row"><span>Average session</span><strong>{weekly.thisWeek.sessions?formatDuration(Math.round(weekly.thisWeek.avgSeconds/60)):"–"}</strong><small>vs {weekly.lastWeek.sessions?formatDuration(Math.round(weekly.lastWeek.avgSeconds/60)):"–"}</small>{changeBadge(weekly.changes.avgSeconds)}</div>
    </div>
   </section>
  </div>
  <div className="records-grid">
   <div className="record-card"><Trophy size={18}/><strong>{records.longestSession.seconds?formatDuration(Math.round(records.longestSession.seconds/60)):"–"}</strong><span>Longest session{records.longestSession.day?" · "+formatDate(records.longestSession.day,{month:"short",day:"numeric"}):""}</span></div>
   <div className="record-card"><Zap size={18}/><strong>{records.best?formatDuration(Math.round(records.best.seconds/60)):"–"}</strong><span>Best day{records.best?" · "+formatDate(records.best.day,{month:"short",day:"numeric"}):" (last 12 weeks)"}</span></div>
   <div className="record-card"><Flame size={18}/><strong>{records.streak+" day"+(records.streak===1?"":"s")}</strong><span>Longest streak</span></div>
   <div className="record-card"><Clock3 size={18}/><strong>{totalHours.toFixed(1)+"h"}</strong><span>{"Total focus · "+(analytics?.totalSessions??0)+" sessions"}</span></div>
  </div>
  <div className="stats-grid">
   <section className="panel subject-breakdown">
    <div className="panel-heading"><div><div className="eyebrow">WHERE YOUR TIME GOES</div><h2>Subject balance</h2></div>
     <div className="range-toggle" role="group" aria-label="Balance range"><button type="button" className={balanceRange==="week"?"selected":""} onClick={()=>setBalanceRange("week")}>This week</button><button type="button" className={balanceRange==="all"?"selected":""} onClick={()=>setBalanceRange("all")}>All time</button></div>
    </div>
    {balance.length?<div className="balance-layout">
     <svg className="balance-donut" viewBox="0 0 42 42" role="img" data-no-translate-attrs aria-label={"Subject share: "+balance.map(row=>row.name+" "+Math.round(row.share)+"%").join(", ")}>
      <circle cx="21" cy="21" r="15.915" className="donut-track"/>
      {donutSegments.map(segment=><circle key={segment.name} cx="21" cy="21" r="15.915" className="donut-segment" stroke={segment.color} strokeDasharray={Math.max(0,segment.pct-0.6)+" "+(100-Math.max(0,segment.pct-0.6))} strokeDashoffset={segment.offset}/>)}
      <text x="21" y="20" className="donut-center" textLength="23" lengthAdjust="spacingAndGlyphs">{formatDuration(Math.round(donutTotal/60))}</text>
      <text x="21" y="25" className="donut-center-sub" textLength="18" lengthAdjust="spacingAndGlyphs">{balanceRange==="week"?"this week":"all time"}</text>
     </svg>
     <div className="balance-rows">{balance.map(row=><div className="breakdown-row" key={row.name}><span className="subject-dot" style={{background:row.color}}/><strong>{row.subjectId?<UserText>{row.name}</UserText>:"Unassigned"}</strong><span>{formatDuration(Math.round(row.seconds/60))} · {Math.round(row.share)}%</span><div className="breakdown-meter"><i style={{width:row.share+"%",background:row.color}}/></div></div>)}</div>
    </div>:<div className="compact-empty">{balanceRange==="week"?"No focus recorded in the last 7 days yet.":"Complete a few focus sessions to see your subject balance."}</div>}
   </section>
   <section className="panel exam-countdown-panel">
    <div className="panel-heading"><div><div className="eyebrow">EXAM COUNTDOWN</div><h2>Days left, hours in</h2></div><GraduationCap size={17}/></div>
    {countdowns.length?<div className="countdown-rows">{countdowns.map(exam=><div className="countdown-row" key={exam.id}><span className="subject-dot" style={{background:exam.color}}/><div><strong><UserText>{exam.subjectName||exam.title}</UserText></strong><span>{formatDate(exam.startsAt,{weekday:"short",month:"short",day:"numeric"})} · {(exam.studiedSeconds/3600).toFixed(1)}h studied</span></div><span className={"countdown-days"+(exam.daysLeft<=7?" urgent":exam.daysLeft<=14?" soon":"")}>{exam.daysLeft===0?"today":exam.daysLeft+"d"}</span></div>)}</div>
    :<div className="compact-empty">No upcoming exams. Add one in Exams &amp; deadlines to track days left against hours studied.</div>}
   </section>
  </div>
  <section className="panel rhythm-panel">
   <div className="panel-heading"><div><div className="eyebrow">CONSISTENCY WITHOUT PRESSURE</div><h2>Study rhythm</h2></div><span className="chart-unit">Recent days · next 7 days</span></div>
   <div className="rhythm-metrics">
    <div><strong>{studyRhythm.currentStreakDays}</strong><span>Streak continuity days</span></div>
    <div><strong>{studyRhythm.studyDaysLast30}</strong><span>Actual study days · last 30</span></div>
    <div><strong>{studyRhythm.restDaysInStreak}</strong><span>Rest days in streak</span></div>
    <div><strong>{studyRhythm.exceptionDaysInStreak}</strong><span>Exception days in streak</span></div>
   </div>
   <div className="rhythm-explanation">A study day requires completed focus time. Planned Rest and Exception Days keep an existing streak going, but never add study days or focus minutes. An unmarked missed day ends the streak.</div>
   {studyRhythm.awaitingToday&&<div className="rhythm-today-note">Today is still open. Yesterday’s streak remains active while you still have time to study or mark today.</div>}
   <div className="rhythm-calendar" aria-label="Recent and upcoming study activity">
    {studyRhythm.calendar.map(day=><button type="button" key={day.date} className={"rhythm-day status-"+day.status+(selectedDate===day.date?" selected":"")} title={formatDate(day.date,{weekday:"long",month:"short",day:"numeric"})+": "+statusLabel(day.status)} aria-label={formatDate(day.date,{weekday:"long",month:"short",day:"numeric"})+": "+statusLabel(day.status)} aria-pressed={selectedDate===day.date} onClick={()=>setSelectedDate(day.date)}><span>{Number(day.date.slice(-2))}</span></button>)}
   </div>
   <div className="rhythm-legend"><span><i className="status-study"/> Study</span><span><i className="status-rest"/> Planned rest</span><span><i className="status-exception"/> Exception</span><span><i className="status-missed"/> Missed</span><span><i className="status-open"/> Today open</span><span><i className="status-upcoming"/> Upcoming</span></div>
   <div className="rhythm-editor">
    <div className="rhythm-editor-heading"><div><div className="eyebrow">MARK A DAY</div><h3>{formatDate(selectedDate,{weekday:"long",month:"long",day:"numeric",year:"numeric"})}</h3></div>{selectedMarker&&<span className="rhythm-existing-label">Saved marker</span>}</div>
    <div className="rhythm-editor-fields">
     <label><span>Date</span><DateField className="marker-date-field" ariaLabel="Marker date" value={selectedDate} onChange={value=>{if(value)setSelectedDate(value);}}/></label>
     <div className="rhythm-editor-field"><span>Day type</span><SelectField ariaLabel="Day type" value={markerType} onChange={value=>setMarkerType(value as "rest"|"exception")} options={[{value:"rest",label:"Planned Rest"},{value:"exception",label:"Exception Day"}]}/></div>
     <label className="rhythm-note-field"><span>Optional note</span><input type="text" maxLength={500} value={markerNote} onChange={event=>setMarkerNote(event.target.value)} placeholder="e.g. Recovery day or unexpected travel"/></label>
    </div>
    {selectedHasStudy&&<p className="rhythm-helper">Completed focus activity is recorded for this date, so it remains a study day even while a marker is saved.</p>}
    <div className="rhythm-actions"><button className="button primary" onClick={()=>onSaveMarker(selectedDate,markerType,markerNote)}>{selectedMarker?"Update marker":"Save marker"}</button>{selectedMarker&&<button className="button secondary" onClick={()=>onDeleteMarker(selectedDate)}><Trash2 size={14}/> Remove marker</button>}</div>
   </div>
   {studyRhythm.currentStreakDays>0?<details className="rhythm-included"><summary>Inspect the {studyRhythm.currentStreakDays} dates included in this streak</summary><div className="rhythm-included-list">{studyRhythm.includedDates.map(day=><span key={day.date} className={"included-"+day.status}>{formatDate(day.date,{month:"short",day:"numeric",year:"numeric"})} · {statusLabel(day.status)}</span>)}</div></details>:<div className="rhythm-empty">Your next streak starts with a real focus session. Marked rest days alone never create one.</div>}
  </section>
  <div className="stats-grid"><section className="panel chart-panel"><div className="panel-heading"><div><div className="eyebrow">LAST 7 DAYS</div><h2>Daily focus time</h2></div><span className="chart-unit">Minutes</span></div><div className="bar-chart">{Array.from({length:7},(_,i)=>{const day=new Date();day.setDate(day.getDate()-6+i);const key=localDateKey(day);const found=analytics?.daily.find(x=>x.day===key);const mins=(found?.seconds||0)/60;return <div className="bar-column" key={key}><div className="bar-value">{mins?Math.round(mins):"–"}</div><div className="bar-track"><span style={{height:Math.max(mins?5:0,mins/maxDaily*100)+"%"}}/></div><small>{new Intl.DateTimeFormat(languageLocale(storedLanguage()),{weekday:"short"}).format(day)}</small></div>;})}</div></section>
  </div>
 </>;
}

function SettingsPage({settings,onUpdate,onExport,onExportEncrypted,onImport,onReplayTour,onSaveName,onSaveAvatar}:{settings:Settings;onUpdate:(key:string,value:string)=>void;onExport:()=>void;onExportEncrypted:(password:string)=>Promise<{status:"saved";path:string}|{status:"cancelled"}>;onImport:(file:File,password:string)=>Promise<void>;onReplayTour:()=>void;onSaveName:(name:string)=>Promise<void>;onSaveAvatar:(avatar:string)=>Promise<void>}){
 return <><PageHeading eyebrow="MAKE STUDYFLOW YOURS" title="Settings" description="Set a study rhythm that fits your real life."/><div className="settings-layout"><ProfileSection displayName={settings.display_name} avatar={settings.profile_avatar} onSaveName={onSaveName} onSaveAvatar={onSaveAvatar}/><section className="panel settings-section"><div className="settings-section-head"><div className="settings-icon"><Target size={18}/></div><div><h2>Study preferences</h2><p>These values guide your automatic study plans.</p></div></div><div className="settings-row"><div><strong>Daily focus goal</strong><span>Your target for recorded study time.</span></div><SelectField ariaLabel="Daily focus goal" value={String(settings.daily_goal_minutes)} onChange={value=>onUpdate("daily_goal_minutes",value)} options={[{value:"60",label:"1 hour"},{value:"120",label:"2 hours"},{value:"180",label:"3 hours"},{value:"240",label:"4 hours"},{value:"300",label:"5 hours"},{value:"360",label:"6 hours"}]}/></div><div className="settings-row"><div><strong>Preferred focus session</strong><span>Applies to the Focus Room immediately and guides automatic study plans. If a session is already running, it applies to the next session.</span></div><SelectField ariaLabel="Preferred focus session" value={String(settings.preferred_session_minutes)} onChange={value=>onUpdate("preferred_session_minutes",value)} options={[...new Set([25,40,45,50,60,settings.preferred_session_minutes])].sort((a,b)=>a-b).map(minutes=>({value:String(minutes),label:`${minutes} minutes`}))}/></div><div className="settings-row"><div><strong>Short break</strong><span>Recovery time between focus blocks.</span></div><SelectField ariaLabel="Short break" value={String(settings.short_break_minutes)} onChange={value=>onUpdate("short_break_minutes",value)} options={[5,10,15].map(minutes=>({value:String(minutes),label:`${minutes} minutes`}))}/></div><div className="settings-row"><div><strong>Long break</strong><span>Longer recovery after several sessions.</span></div><SelectField ariaLabel="Long break" value={String(settings.long_break_minutes)} onChange={value=>onUpdate("long_break_minutes",value)} options={[15,20,30].map(minutes=>({value:String(minutes),label:`${minutes} minutes`}))}/></div></section>
 <section className="panel settings-section"><div className="settings-section-head"><div className="settings-icon"><CalendarDays size={18}/></div><div><h2>Available study hours</h2><p>The scheduler will only place sessions inside this window.</p></div></div><div className="settings-row"><div><strong>Start time</strong><span>Your usual earliest study time.</span></div><input type="time" value={settings.availability_start} onChange={e=>onUpdate("availability_start",e.target.value)}/></div><div className="settings-row"><div><strong>End time</strong><span>Your usual latest study time.</span></div><input type="time" value={settings.availability_end} onChange={e=>onUpdate("availability_end",e.target.value)}/></div><div className="settings-row days-setting"><div><strong>Available days</strong><span>Choose the days the planner can use.</span></div><div className="day-toggles">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((day,i)=><button key={day} className={settings.available_days.includes(i)?"selected":""} onClick={()=>{const next=settings.available_days.includes(i)?settings.available_days.filter(x=>x!==i):[...settings.available_days,i].sort();onUpdate("available_days",JSON.stringify(next));}}>{day}</button>)}</div></div></section>
 <section className="panel settings-section"><div className="settings-section-head"><div className="settings-icon"><Languages size={18}/></div><div><h2>Language</h2><p>Choose the interface language. English is the default; Arabic switches the whole interface to right-to-left.</p></div></div><div className="settings-row"><div><strong>Interface language</strong><span>Applies everywhere, right away — including dialogs and the mini windows.</span></div><SelectField ariaLabel="Interface language" value={settings.language==="ar"?"ar":"en"} onChange={value=>onUpdate("language",value)} options={[{value:"en",label:"English"},{value:"ar",label:"العربية"}]}/></div></section>
 <MyMusicSettings/>
 <section className="panel settings-section appearance-section"><div className="settings-section-head"><div className="settings-icon"><Moon size={18}/></div><div><h2>Appearance</h2><p>Pick a color theme — it applies everywhere, right away.</p></div></div><div className="theme-gallery" role="radiogroup" aria-label="Color theme">{THEMES.map(theme=>{const active=normalizeTheme(settings.theme)===theme.id;return <article key={theme.id} className={`theme-card ${active?"active":""}`}><div className="theme-palette" aria-hidden="true">{theme.swatch.map(color=><span key={color} style={{background:color}}/>)}</div><div className="theme-card-body"><div className="theme-card-head"><strong>{theme.label}</strong>{active&&<span className="theme-active-badge">Active</span>}</div><p>{theme.description}</p><span className="theme-mode">{theme.mode==="dark"?"Dark theme":"Light theme"}</span><button type="button" role="radio" aria-checked={active} className={`button ${active?"secondary":"primary"} small theme-apply`} disabled={active} onClick={()=>onUpdate("theme",theme.id)}>{active?<><Check size={14}/> Applied</>:"Apply"}</button></div></article>;})}</div></section>

 <section className="panel settings-section" data-tour="settings-tour"><div className="settings-section-head"><div className="settings-icon"><LifeBuoy size={18}/></div><div><h2>App tour</h2><p>A guided walk through Home, Focus, Translator, Planner, Tasks, and Statistics.</p></div></div><div className="settings-row"><div><strong>Replay the app tour</strong><span>Spotlights each page and explains what it does, one step at a time.</span></div><button className="button secondary small" onClick={onReplayTour}><LifeBuoy size={14}/> Start tour</button></div></section>
 <UpdatesSettings/>
 <BackupSettings onExport={onExport} onExportEncrypted={onExportEncrypted} onImport={onImport}/></div></>;
}

function ProfileSection({displayName,avatar,onSaveName,onSaveAvatar}:{displayName:string;avatar:string;onSaveName:(name:string)=>Promise<void>;onSaveAvatar:(avatar:string)=>Promise<void>}){
 const [nameDraft,setNameDraft]=useState(displayName);
 const [nameMessage,setNameMessage]=useState("");
 useEffect(()=>{setNameDraft(displayName);},[displayName]);
 async function saveName(){const clean=normalizeDisplayName(nameDraft);await onSaveName(clean);setNameDraft(clean);setNameMessage(clean?`Nice to meet you, ${firstName(clean)}. StudyFlow will greet you by name.`:"Name cleared. StudyFlow will keep things neutral.");}
 const [avatarBusy,setAvatarBusy]=useState(false);
 const [avatarMessage,setAvatarMessage]=useState("");
 async function pickAvatar(file:File|undefined){if(!file)return;setAvatarBusy(true);setAvatarMessage("");try{const dataUrl=await fileToAvatarDataUrl(file);await onSaveAvatar(dataUrl);setAvatarMessage("Profile picture saved. It now greets you on your dashboard and in the top bar.");}catch(e){setAvatarMessage(e instanceof Error?e.message:"That image could not be used as a profile picture.");}finally{setAvatarBusy(false);}}
 async function removeAvatar(){await onSaveAvatar("");setAvatarMessage("Profile picture removed. Your initial is back.");}
 return <div id="settings-profile" className="settings-profile-block">
  <section className="panel integration-card" style={{marginBottom:14}}>
    <h3>Your name</h3><p>StudyFlow will address you by name — on your dashboard, in the planner, and in the Focus Room. Optional, stored only on this device, no account.</p>
    <label className="form-field client-id-field"><span>What should StudyFlow call you?</span><input dir="auto" value={nameDraft} maxLength={60} onChange={e=>{setNameDraft(e.target.value);setNameMessage("");}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void saveName();}}} placeholder="e.g. Your name"/></label>
    <div className="integration-actions"><button className="button primary" onClick={()=>void saveName()} disabled={normalizeDisplayName(nameDraft)===displayName}><Check size={14}/> Save name</button>{displayName&&<button className="button secondary" onClick={()=>{setNameDraft("");void onSaveName("");setNameMessage("Name cleared. StudyFlow will keep things neutral.");}}>Clear</button>}</div>
    {nameMessage&&<div className="playlist-message" dir="auto">{nameMessage}</div>}
    {normalizeDisplayName(nameDraft)&&<p dir="auto" style={{opacity:.75}}>{greetingLine(nameDraft,new Date().getHours(),localDateKey())}</p>}
    <div className="profile-picture-row">
      <div className="profile-avatar profile-avatar-preview">{avatar?<img src={avatar} alt="Your profile picture"/>:firstName(displayName)?<span data-no-translate dir="auto" style={{fontSize:20,fontWeight:700}}>{[...firstName(displayName)][0].toUpperCase()}</span>:<UserRound size={23}/>}</div>
      <div className="profile-picture-copy"><strong>Profile picture</strong><span>PNG, JPG, or WebP from this PC. It is cropped to a circle, shrunk, and stored only on this device — small enough to travel with your backups.</span>
      <div className="integration-actions">
        <label className={`button ${avatar?"secondary":"primary"}${avatarBusy?" disabled":""}`}>{avatarBusy?"Preparing…":avatar?"Change picture":"Add picture"}<input type="file" accept={AVATAR_ACCEPT} hidden disabled={avatarBusy} onChange={e=>{const file=e.target.files?.[0];e.currentTarget.value="";void pickAvatar(file);}}/></label>
        {avatar&&<button className="button secondary" onClick={()=>void removeAvatar()} disabled={avatarBusy}>Remove</button>}
      </div></div>
    </div>
    {avatarMessage&&<div className="playlist-message">{avatarMessage}</div>}
  </section>
 </div>;
}

function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){
  const modalRef=useDialogFocus(true,onClose);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div ref={modalRef} tabIndex={-1} className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><div><div className="eyebrow">STUDYFLOW WORKSPACE</div><h2>{title}</h2></div><button className="icon-button" aria-label={`Close ${title}`} onClick={onClose}><X size={18}/></button></div>{children}</div></div>;
}
function FormActions({onCancel,submit="Save"}:{onCancel:()=>void;submit?:string}){return <div className="form-actions"><button type="button" className="button ghost" onClick={onCancel}>Cancel</button><button type="submit" className="button primary">{submit}</button></div>;}
function TaskForm({subjects,initialTask,onSave,onCancel}:{subjects:Subject[];initialTask?:Task;onSave:(d:Partial<Task>&Pick<Task,"title">)=>void;onCancel:()=>void}){
 const [title,setTitle]=useState(initialTask?.title||"");const [subject,setSubject]=useState(initialTask?.subject_id||"");const [priority,setPriority]=useState<Task["priority"]>(initialTask?.priority||"medium");const [category,setCategory]=useState(initialTask?.category||"Study");const [due,setDue]=useState(initialTask?initialTask.due_at?localDateKey(new Date(initialTask.due_at)):"":defaultDueDateKey());const [estimate,setEstimate]=useState(String(initialTask?.estimate_minutes||45));const [description,setDescription]=useState(initialTask?.description||"");const [resumePoint,setResumePoint]=useState(initialTask?.resume_point||"");
 return <form onSubmit={e=>{e.preventDefault();if(title.trim())onSave({title:title.trim(),subject_id:subject||null,priority,category,due_at:due?new Date(`${due}T23:59:00`).toISOString():null,estimate_minutes:Number(estimate),description,resume_point:resumePoint.trim()});}}><label className="form-field"><span>Task name</span><input autoFocus required value={title} onChange={e=>setTitle(e.target.value)} placeholder="What do you need to do?"/></label><div className="form-grid"><div className="form-field"><span>Subject</span><SelectField ariaLabel="Subject" value={subject} onChange={setSubject} options={[{value:"",label:"No subject"},...subjects.map(s=>({value:s.id,label:s.name,noTranslate:true}))]}/></div><div className="form-field"><span>Priority</span><SelectField ariaLabel="Priority" value={priority} onChange={value=>setPriority(value as Task["priority"])} options={[{value:"critical",label:"Critical"},{value:"high",label:"High"},{value:"medium",label:"Medium"},{value:"low",label:"Low"}]}/></div><div className="form-field"><span>Category</span><SelectField ariaLabel="Category" value={category} onChange={setCategory} options={["Study","Assignment","Revision","Project","Exam preparation","Personal"].map(name=>({value:name,label:name}))}/></div><label className="form-field"><span>Estimated time (minutes)</span><input type="number" min="5" step="5" required value={estimate} onChange={e=>setEstimate(e.target.value)}/></label><div className="form-field full-field"><span>Due date</span><DateField ariaLabel="Due date" placeholder="No due date" allowClear value={due} onChange={setDue}/></div></div><label className="form-field"><span>Notes (optional)</span><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3} placeholder="Add a little context..."/></label><label className="form-field"><span>Where did you stop? (optional)</span><textarea value={resumePoint} onChange={e=>setResumePoint(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Stopped at page 42 after EPON types..."/></label><FormActions onCancel={onCancel} submit={initialTask?"Save changes":"Create task"}/></form>;
}
function SubjectForm({onSave,onCancel}:{onSave:(d:Partial<Subject>&Pick<Subject,"name">)=>void;onCancel:()=>void}){
 const [name,setName]=useState("");const [code,setCode]=useState("");const [instructor,setInstructor]=useState("");const [semester,setSemester]=useState("Current semester");const [color,setColor]=useState("#72b6a2");
 return <form onSubmit={e=>{e.preventDefault();if(name.trim())onSave({name:name.trim(),code,instructor,semester,color});}}><label className="form-field"><span>Subject name</span><input autoFocus required value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Computer Networks"/></label><div className="form-grid"><label className="form-field"><span>Short code</span><input value={code} onChange={e=>setCode(e.target.value)} placeholder="e.g. CNET"/></label><label className="form-field"><span>Instructor</span><input value={instructor} onChange={e=>setInstructor(e.target.value)} placeholder="Optional"/></label><label className="form-field full-field"><span>Semester</span><input value={semester} onChange={e=>setSemester(e.target.value)}/></label></div><label className="form-field"><span>Subject color</span><div className="color-options">{["#72b6a2","#8f8bd8","#d5a36b","#7da9d6","#d47f8b","#8bb56d"].map(c=><button type="button" key={c} className={color===c?"chosen":""} style={{background:c}} onClick={()=>setColor(c)}/>)}<label className={`custom-color-swatch ${!["#72b6a2","#8f8bd8","#d5a36b","#7da9d6","#d47f8b","#8bb56d"].includes(color)?"chosen":""}`} style={{background:color}} title="Custom color"><span aria-hidden="true">+</span><input type="color" aria-label="Custom subject color" value={color} onChange={e=>setColor(e.target.value)}/></label></div></label><FormActions onCancel={onCancel} submit="Add subject"/></form>;
}
function ExamForm({subjects,onSave,onCancel}:{subjects:Subject[];onSave:(d:Partial<Exam>&Pick<Exam,"title"|"starts_at">)=>void;onCancel:()=>void}){
 const [title,setTitle]=useState("");const [subject,setSubject]=useState("");const [date,setDate]=useState(localDateKey());const [time,setTime]=useState("09:00");const [difficulty,setDifficulty]=useState("3");const [prep,setPrep]=useState("300");
 return <form onSubmit={e=>{e.preventDefault();if(title.trim())onSave({title:title.trim(),subject_id:subject||null,starts_at:new Date(`${date}T${time}:00`).toISOString(),difficulty:Number(difficulty),importance:3,preparation_minutes:Number(prep)});}}><label className="form-field"><span>Exam name</span><input autoFocus required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Computer Networks final"/></label><div className="form-grid"><div className="form-field"><span>Subject</span><SelectField ariaLabel="Subject" value={subject} onChange={setSubject} options={[{value:"",label:"General"},...subjects.map(s=>({value:s.id,label:s.name,noTranslate:true}))]}/></div><div className="form-field"><span>Difficulty</span><SelectField ariaLabel="Difficulty" value={difficulty} onChange={setDifficulty} options={[1,2,3,4,5].map(n=>({value:String(n),label:`${n} / 5`}))}/></div><div className="form-field"><span>Exam date</span><DateField ariaLabel="Exam date" value={date} onChange={value=>{if(value)setDate(value);}}/></div><label className="form-field"><span>Time</span><input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label><label className="form-field full-field"><span>Estimated preparation (minutes)</span><input type="number" min="30" step="15" required value={prep} onChange={e=>setPrep(e.target.value)}/></label></div><FormActions onCancel={onCancel} submit="Add exam"/></form>;
}
function LectureForm({subjects,onSave,onCancel}:{subjects:Subject[];onSave:(d:Partial<Lecture>&Pick<Lecture,"subject_id"|"weekday"|"start_time"|"end_time">)=>void;onCancel:()=>void}){
 const [subject,setSubject]=useState(subjects[0]?.id||"");const [title,setTitle]=useState("Lecture");const [day,setDay]=useState("1");const [start,setStart]=useState("10:00");const [end,setEnd]=useState("11:30");const [location,setLocation]=useState("");
 return <form onSubmit={e=>{e.preventDefault();if(subject&&end>start)onSave({subject_id:subject,title,weekday:Number(day),start_time:start,end_time:end,location});}}><div className="form-field"><span>Subject</span><SelectField ariaLabel="Subject" placeholder="Choose a subject" required value={subject} onChange={setSubject} emptyText="Create a subject before adding a lecture." options={subjects.map(s=>({value:s.id,label:s.name,noTranslate:true}))}/></div><div className="form-grid"><label className="form-field"><span>Lecture title</span><input value={title} onChange={e=>setTitle(e.target.value)}/></label><div className="form-field"><span>Day</span><SelectField ariaLabel="Day" value={day} onChange={setDay} options={["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"].map((d,i)=>({value:String(i),label:d}))}/></div><label className="form-field"><span>Start</span><input type="time" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="form-field"><span>End</span><input type="time" value={end} onChange={e=>setEnd(e.target.value)}/></label><label className="form-field full-field"><span>Location (optional)</span><input value={location} onChange={e=>setLocation(e.target.value)} placeholder="Room or campus"/></label></div>{!subjects.length&&<p className="form-warning">Create a subject before adding a lecture.</p>}<FormActions onCancel={onCancel} submit="Add lecture"/></form>;
}

function TopicForm({examId,onSave,onCancel}:{examId:string;onSave:(d:Partial<ExamTopic>&Pick<ExamTopic,"exam_id"|"title">)=>void;onCancel:()=>void}){
 const [title,setTitle]=useState("");const [estimate,setEstimate]=useState("45");const [difficulty,setDifficulty]=useState("3");const [importance,setImportance]=useState("3");
 return <form onSubmit={e=>{e.preventDefault();if(title.trim())onSave({exam_id:examId,title:title.trim(),estimate_minutes:Number(estimate),difficulty:Number(difficulty),importance:Number(importance)});}}><label className="form-field"><span>Chapter or topic</span><input autoFocus required value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Ethernet switching"/></label><div className="form-grid"><label className="form-field"><span>Estimated preparation (minutes)</span><input type="number" min="5" step="5" required value={estimate} onChange={e=>setEstimate(e.target.value)}/></label><div className="form-field"><span>Difficulty</span><SelectField ariaLabel="Difficulty" value={difficulty} onChange={setDifficulty} options={[1,2,3,4,5].map(n=>({value:String(n),label:`${n}/5`}))}/></div><div className="form-field full-field"><span>Importance</span><SelectField ariaLabel="Importance" value={importance} onChange={setImportance} options={[1,2,3,4,5].map(n=>({value:String(n),label:`${n}/5`}))}/></div></div><FormActions onCancel={onCancel} submit="Add topic"/></form>;
}
