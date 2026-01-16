import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Separator } from "@/components/ui/separator";
import { 
  Play, 
  ClipboardCheck, 
  Loader2, 
  CheckCircle2, 
  XCircle,
  AlertCircle,
  ArrowLeft,
  MessageSquare,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  User,
  Bot,
  History,
  Save,
  Trash2
} from "lucide-react";
import { Link } from "wouter";
import { ThemeToggle } from "@/components/theme-toggle";
import { ModelSelector } from "@/components/model-selector";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { RunSession } from "@shared/schema";

interface TestStep {
  caseId: string;
  stepNumber: number;
  userQuery: string;
  expectedOutput: string;
  actualOutput?: string;
  status: "pending" | "running" | "graded_pass" | "graded_fail";
  gradeReason?: string;
  gradeScore?: number;
  rowNumber: number;
}

interface TestCase {
  id: string;
  description?: string;
  steps: TestStep[];
  isSelected: boolean;
  status: "idle" | "running" | "complete";
}

interface RawTestCase {
  rowIndex: number;
  TESTCASE_NUMBER?: string | number;
  MTX_CASE_ID?: string | number;
  CASE_ID?: string | number;
  STEP?: string | number;
  MTX_STEP?: string | number;
  STEP_NUMBER?: string | number;
  MTX_USER_QUERY?: string;
  USER_QUERY?: string;
  INPUT?: string;
  EXPECTED_OUTPUT?: string;
  MTX_EXPECTED_OUTPUT?: string;
  [key: string]: unknown;
}

interface TestCasesResponse {
  sheetName: string;
  headers: string[];
  testCases: RawTestCase[];
  totalCount: number;
}

interface RunResult {
  RUN_ID: string;
  CASE_ID: string;
  STEP?: number;
  ACTUAL_OUTPUT: string;
  EXPECTED_OUTPUT?: string;
  USER_QUERY?: string;
  STATUS?: string;
}

interface EvaluationResult {
  RUN_ID?: string;
  CASE_ID: string;
  STEP: number;
  // Support both uppercase and lowercase field names
  GRADE_SCORE?: number;
  GRADE_PASS?: boolean;
  GRADE_REASON?: string;
  grade_score?: number;
  grade_pass?: boolean;
  grade_reason?: string;
}

function getCaseId(tc: RawTestCase): string {
  const id = tc.MTX_CASE_ID || tc.CASE_ID || tc.TESTCASE_NUMBER;
  return id !== undefined && id !== null ? String(id) : "";
}

function getStepNumber(tc: RawTestCase): number {
  const step = tc.STEP || tc.MTX_STEP || tc.STEP_NUMBER;
  return step !== undefined && step !== null ? Number(step) : 1;
}

function getUserQuery(tc: RawTestCase): string {
  return tc.MTX_USER_QUERY || tc.USER_QUERY || tc.INPUT || "";
}

function getExpectedOutput(tc: RawTestCase): string {
  return tc.EXPECTED_OUTPUT || tc.MTX_EXPECTED_OUTPUT || "";
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  
  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  return `${seconds}s`;
}

function groupTestCases(rawCases: RawTestCase[]): Map<string, TestCase> {
  const grouped = new Map<string, TestCase>();
  
  for (const raw of rawCases) {
    const caseId = getCaseId(raw);
    if (!caseId) continue;
    
    const step: TestStep = {
      caseId,
      stepNumber: getStepNumber(raw),
      userQuery: getUserQuery(raw),
      expectedOutput: getExpectedOutput(raw),
      status: "pending",
      rowNumber: raw.rowIndex,
    };
    
    if (grouped.has(caseId)) {
      grouped.get(caseId)!.steps.push(step);
    } else {
      grouped.set(caseId, {
        id: caseId,
        description: step.userQuery.slice(0, 50) + (step.userQuery.length > 50 ? "..." : ""),
        steps: [step],
        isSelected: false,
        status: "idle",
      });
    }
  }
  
  Array.from(grouped.values()).forEach((testCase: TestCase) => {
    testCase.steps.sort((a: TestStep, b: TestStep) => a.stepNumber - b.stepNumber);
  });
  
  return grouped;
}

function formatExpectedOutput(content: string): string {
  if (!content) return "";
  
  try {
    const parsed = JSON.parse(content);
    
    if (parsed.response && typeof parsed.response === "string") {
      let response = parsed.response;
      response = response.replace(/<answer>|<\/answer>/g, "").trim();
      
      const jsonMatch = response.match(/```json\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        try {
          const widgetJson = JSON.parse(jsonMatch[1]);
          return JSON.stringify(widgetJson, null, 2);
        } catch {
          return jsonMatch[1];
        }
      }
      return response;
    }
    
    return JSON.stringify(parsed, null, 2);
  } catch {
    return content;
  }
}

function detectWidgetType(content: string): string | null {
  try {
    const parsed = JSON.parse(content);
    
    if (parsed.type) return parsed.type;
    
    if (parsed.response && typeof parsed.response === "string") {
      const jsonMatch = parsed.response.match(/```json\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        const widget = JSON.parse(jsonMatch[1]);
        if (widget.type) return widget.type;
      }
    }
  } catch {}
  return null;
}

function getStatusColor(status: TestStep["status"]): string {
  switch (status) {
    case "graded_pass": return "text-green-600 dark:text-green-400";
    case "graded_fail": return "text-red-600 dark:text-red-400";
    case "running": return "text-blue-600 dark:text-blue-400";
    default: return "text-muted-foreground";
  }
}

function StepRow({ step, isLast }: { step: TestStep; isLast: boolean }) {
  const widgetType = step.expectedOutput ? detectWidgetType(step.expectedOutput) : null;
  const formattedExpected = formatExpectedOutput(step.expectedOutput);
  
  return (
    <div className="relative pl-6">
      <div className={`absolute left-2 top-0 bottom-0 w-0.5 bg-border ${isLast ? "h-6" : ""}`} />
      <div className="absolute left-0 top-3 w-4 h-4 rounded-full border-2 border-border bg-background flex items-center justify-center">
        {step.status === "graded_pass" && <CheckCircle2 className="h-3 w-3 text-green-500" />}
        {step.status === "graded_fail" && <XCircle className="h-3 w-3 text-red-500" />}
        {step.status === "running" && <Loader2 className="h-3 w-3 animate-spin text-blue-500" />}
        {step.status === "pending" && <div className="h-2 w-2 rounded-full bg-muted-foreground/30" />}
      </div>
      
      <div className="space-y-2 pb-4">
        <div className="flex items-start gap-2">
          <Badge variant="outline" className="shrink-0 text-xs">
            Step {step.stepNumber}
          </Badge>
          {widgetType && (
            <Badge variant="secondary" className="shrink-0 text-xs">
              {widgetType}
            </Badge>
          )}
        </div>
        
        <div className="bg-muted/30 rounded-md p-3 space-y-2">
          <div className="flex items-start gap-2">
            <User className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
            <p className="text-sm">{step.userQuery || <span className="italic text-muted-foreground">No query</span>}</p>
          </div>
          
          {step.actualOutput && (
            <div className="flex items-start gap-2">
              <Bot className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
              <p className="text-sm text-muted-foreground line-clamp-3">{step.actualOutput}</p>
            </div>
          )}
        </div>
        
        {step.expectedOutput && (
          <details className="group">
            <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">
              Expected output
            </summary>
            <pre className="mt-1 text-xs font-mono bg-muted/20 p-2 rounded overflow-x-auto max-h-32 overflow-y-auto">
              {formattedExpected}
            </pre>
          </details>
        )}
        
        {step.status === "graded_fail" && (
          <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-md p-3 space-y-2">
            {step.gradeReason && (
              <p className="text-xs text-red-700 dark:text-red-300 font-medium">{step.gradeReason}</p>
            )}
            {(step.expectedOutput || step.actualOutput) && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-green-700 dark:text-green-400 font-medium block mb-1">Expected:</span>
                  <pre className="bg-green-100 dark:bg-green-900/30 p-2 rounded text-green-800 dark:text-green-300 overflow-x-auto max-h-24 overflow-y-auto font-mono whitespace-pre-wrap">
                    {formatExpectedOutput(step.expectedOutput) || "N/A"}
                  </pre>
                </div>
                <div>
                  <span className="text-red-700 dark:text-red-400 font-medium block mb-1">Actual:</span>
                  <pre className="bg-red-100 dark:bg-red-900/30 p-2 rounded text-red-800 dark:text-red-300 overflow-x-auto max-h-24 overflow-y-auto font-mono whitespace-pre-wrap">
                    {step.actualOutput || "N/A"}
                  </pre>
                </div>
              </div>
            )}
            {step.gradeScore !== undefined && (
              <p className="text-xs text-red-600 dark:text-red-400">Score: {step.gradeScore}/10</p>
            )}
          </div>
        )}
        
        {step.status === "graded_pass" && (
          <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-md p-3 space-y-2">
            {step.gradeReason && (
              <p className="text-xs text-green-700 dark:text-green-300">{step.gradeReason}</p>
            )}
            {step.gradeScore !== undefined && (
              <p className="text-xs text-green-600 dark:text-green-400 font-medium">Score: {step.gradeScore}/10</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function TestCaseCard({ 
  testCase, 
  onToggleSelect,
  expanded,
  onToggleExpand 
}: { 
  testCase: TestCase;
  onToggleSelect: () => void;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  const passedSteps = testCase.steps.filter(s => s.status === "graded_pass").length;
  const failedSteps = testCase.steps.filter(s => s.status === "graded_fail").length;
  const totalSteps = testCase.steps.length;
  
  return (
    <Card className="overflow-visible">
      <Collapsible open={expanded} onOpenChange={onToggleExpand}>
        <CardHeader className="p-3">
          <div className="flex items-center gap-3">
            <Checkbox 
              checked={testCase.isSelected}
              onCheckedChange={onToggleSelect}
              onClick={(e) => e.stopPropagation()}
              data-testid={`checkbox-case-${testCase.id}`}
            />
            <CollapsibleTrigger asChild>
              <button className="flex-1 flex items-center gap-2 text-left hover-elevate rounded-md p-1 -m-1">
                {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                <Badge variant="default" className="font-mono">
                  {testCase.id}
                </Badge>
                <Badge variant="outline" className="text-xs">
                  {totalSteps} step{totalSteps !== 1 ? "s" : ""}
                </Badge>
                {testCase.status === "running" && (
                  <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                )}
              </button>
            </CollapsibleTrigger>
            
            <div className="flex items-center gap-1">
              {passedSteps > 0 && (
                <Badge variant="outline" className="text-green-600 border-green-600/30 bg-green-50 dark:bg-green-950/30 text-xs">
                  {passedSteps} passed
                </Badge>
              )}
              {failedSteps > 0 && (
                <Badge variant="outline" className="text-red-600 border-red-600/30 bg-red-50 dark:bg-red-950/30 text-xs">
                  {failedSteps} failed
                </Badge>
              )}
            </div>
          </div>
          
          {totalSteps > 0 && (passedSteps > 0 || failedSteps > 0) && (
            <div className="flex gap-0.5 mt-2">
              {testCase.steps.map((step, idx) => (
                <div 
                  key={idx}
                  className={`h-1.5 flex-1 rounded-full ${
                    step.status === "graded_pass" ? "bg-green-500" :
                    step.status === "graded_fail" ? "bg-red-500" :
                    step.status === "running" ? "bg-blue-500 animate-pulse" :
                    "bg-muted"
                  }`}
                />
              ))}
            </div>
          )}
        </CardHeader>
        
        <CollapsibleContent>
          <CardContent className="pt-0 pb-3 px-3">
            <Separator className="mb-3" />
            <div className="space-y-0">
              {testCase.steps.map((step, idx) => (
                <StepRow 
                  key={step.rowNumber} 
                  step={step} 
                  isLast={idx === testCase.steps.length - 1}
                />
              ))}
            </div>
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

export default function ConversationalRunnerPage() {
  const [testCases, setTestCases] = useState<Map<string, TestCase>>(new Map());
  const [expandedCases, setExpandedCases] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedModel, setSelectedModel] = useState<string>("qwen/qwen3-32b");
  const [provider, setProvider] = useState<string>("");
  const [currentRunId, setCurrentRunId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [evaluationComplete, setEvaluationComplete] = useState(false);
  const [runStartTime, setRunStartTime] = useState<number | null>(null);
  const [runEndTime, setRunEndTime] = useState<number | null>(null);

  const testCasesQuery = useQuery<TestCasesResponse>({
    queryKey: ["/api/test-cases?sheet=MTX_TEST_CASES_V2"],
  });

  const modelsQuery = useQuery<{ data: { id: string }[] }>({
    queryKey: ["/api/models"],
  });

  const historyQuery = useQuery<RunSession[]>({
    queryKey: ["/api/run-sessions"],
    enabled: showHistory,
  });

  const runStats = useMemo(() => {
    const allSteps = Array.from(testCases.values())
      .filter(tc => tc.isSelected)
      .flatMap(tc => tc.steps);
    
    const gradedSteps = allSteps.filter(s => s.status === "graded_pass" || s.status === "graded_fail");
    const passedSteps = allSteps.filter(s => s.status === "graded_pass");
    const failedSteps = allSteps.filter(s => s.status === "graded_fail");
    
    const totalScore = gradedSteps.reduce((sum, s) => sum + (s.gradeScore || 0), 0);
    const averageScore = gradedSteps.length > 0 ? totalScore / gradedSteps.length : 0;
    
    const durationMs = runStartTime && runEndTime ? runEndTime - runStartTime : null;
    
    return {
      totalSteps: allSteps.length,
      gradedSteps: gradedSteps.length,
      passedSteps: passedSteps.length,
      failedSteps: failedSteps.length,
      averageScore: Math.round(averageScore * 10) / 10,
      passRate: gradedSteps.length > 0 ? Math.round((passedSteps.length / gradedSteps.length) * 100) : 0,
      durationMs,
    };
  }, [testCases, runStartTime, runEndTime]);

  useEffect(() => {
    if (testCasesQuery.data?.testCases) {
      const grouped = groupTestCases(testCasesQuery.data.testCases);
      setTestCases(grouped);
    }
  }, [testCasesQuery.data]);

  const filteredCases = useMemo(() => {
    const cases = Array.from(testCases.values());
    if (!searchQuery.trim()) return cases;
    const query = searchQuery.toLowerCase();
    return cases.filter(tc => 
      tc.id.toLowerCase().includes(query) ||
      tc.steps.some(s => s.userQuery.toLowerCase().includes(query))
    );
  }, [testCases, searchQuery]);

  const selectedCount = useMemo(() => {
    return Array.from(testCases.values()).filter(tc => tc.isSelected).length;
  }, [testCases]);

  const toggleCaseSelection = (caseId: string) => {
    setTestCases(prev => {
      const next = new Map(prev);
      const tc = next.get(caseId);
      if (tc) {
        next.set(caseId, { ...tc, isSelected: !tc.isSelected });
      }
      return next;
    });
  };

  const toggleAllSelection = () => {
    const allSelected = filteredCases.every(tc => tc.isSelected);
    setTestCases(prev => {
      const next = new Map(prev);
      for (const tc of filteredCases) {
        const existing = next.get(tc.id);
        if (existing) {
          next.set(tc.id, { ...existing, isSelected: !allSelected });
        }
      }
      return next;
    });
  };

  const toggleExpand = (caseId: string) => {
    setExpandedCases(prev => {
      const next = new Set(prev);
      if (next.has(caseId)) {
        next.delete(caseId);
      } else {
        next.add(caseId);
      }
      return next;
    });
  };

  const runMutation = useMutation({
    mutationFn: async () => {
      const selectedIds = Array.from(testCases.values())
        .filter(tc => tc.isSelected)
        .map(tc => tc.id);
      
      if (selectedIds.length === 0) {
        throw new Error("No test cases selected");
      }

      setEvaluationComplete(false);
      saveHistoryMutation.reset();
      setRunStartTime(Date.now());
      setRunEndTime(null);

      const payload: Record<string, unknown> = {
        specific_ids: selectedIds,
        limit: selectedIds.length,
        model: selectedModel,
      };
      
      if (provider.trim()) {
        payload.provider = provider.trim();
      }

      const response = await apiRequest("POST", "/api/conversation-runner", payload);
      return response.json();
    },
    onSuccess: (data: RunResult[]) => {
      if (data.length > 0 && data[0].RUN_ID) {
        setCurrentRunId(data[0].RUN_ID);
      }
      
      setTestCases(prev => {
        const next = new Map(prev);
        for (const result of data) {
          const caseId = result.CASE_ID;
          const tc = next.get(caseId);
          if (tc) {
            const stepIdx = result.STEP !== undefined ? result.STEP - 1 : 0;
            if (tc.steps[stepIdx]) {
              tc.steps[stepIdx].actualOutput = result.ACTUAL_OUTPUT;
              tc.steps[stepIdx].status = "pending";
            }
            next.set(caseId, { ...tc, status: "complete" });
          }
        }
        return next;
      });
    },
  });

  const evaluateMutation = useMutation({
    mutationFn: async () => {
      if (!currentRunId) throw new Error("No run ID available");
      const response = await apiRequest("POST", "/api/conversation-evaluator", { 
        run_id: currentRunId,
      });
      return response.json();
    },
    onSuccess: (data: EvaluationResult[]) => {
      setTestCases(prev => {
        const next = new Map(prev);
        for (const evaluation of data) {
          const caseId = evaluation.CASE_ID;
          const tc = next.get(caseId);
          if (tc) {
            const stepIdx = evaluation.STEP - 1;
            if (tc.steps[stepIdx]) {
              const gradePass = evaluation.GRADE_PASS ?? evaluation.grade_pass;
              const gradeReason = evaluation.GRADE_REASON ?? evaluation.grade_reason;
              const gradeScore = evaluation.GRADE_SCORE ?? evaluation.grade_score;
              
              tc.steps[stepIdx].status = gradePass ? "graded_pass" : "graded_fail";
              tc.steps[stepIdx].gradeReason = gradeReason;
              tc.steps[stepIdx].gradeScore = gradeScore;
            }
            next.set(caseId, { ...tc });
          }
        }
        return next;
      });
      setEvaluationComplete(true);
      setRunEndTime(Date.now());
    },
  });

  const saveHistoryMutation = useMutation({
    mutationFn: async () => {
      const selectedCases = Array.from(testCases.values()).filter(tc => tc.isSelected);
      const allSteps = selectedCases.flatMap(tc => tc.steps);
      const gradedSteps = allSteps.filter(s => s.status === "graded_pass" || s.status === "graded_fail");
      const passedSteps = allSteps.filter(s => s.status === "graded_pass");
      
      const totalScore = gradedSteps.reduce((sum, s) => sum + (s.gradeScore || 0), 0);
      const averageScore = gradedSteps.length > 0 ? totalScore / gradedSteps.length : 0;
      
      const resultsData = selectedCases.map(tc => ({
        caseId: tc.id,
        steps: tc.steps.map(s => ({
          stepNumber: s.stepNumber,
          status: s.status,
          gradeScore: s.gradeScore,
          gradeReason: s.gradeReason,
        })),
      }));

      const durationMs = runStartTime && runEndTime ? runEndTime - runStartTime : null;
      
      const payload: Record<string, unknown> = {
        model: selectedModel,
        testCaseIds: selectedCases.map(tc => tc.id),
        totalSteps: allSteps.length,
        passedSteps: passedSteps.length,
        averageScore: Math.round(averageScore * 10) / 10,
        results: resultsData,
      };
      
      if (provider.trim()) {
        payload.provider = provider.trim();
      }
      
      if (durationMs !== null) {
        payload.durationMs = durationMs;
      }

      const response = await apiRequest("POST", "/api/run-sessions", payload);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/run-sessions"] });
    },
  });

  const deleteHistoryMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/run-sessions/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/run-sessions"] });
    },
  });

  return (
    <div className="flex flex-col h-full w-full">
      <header className="flex items-center justify-between gap-4 p-4 border-b border-border shrink-0">
        <div className="flex items-center gap-3">
          <Link href="/">
            <Button variant="ghost" size="icon" data-testid="button-back">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-primary" />
            <h1 className="font-semibold text-lg">Conversation Suite</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={showHistory ? "secondary" : "outline"}
            size="sm"
            onClick={() => setShowHistory(!showHistory)}
            data-testid="button-toggle-history"
          >
            <History className="h-4 w-4 mr-2" />
            History
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex-1 overflow-hidden p-4 flex flex-col gap-4">
        <Card className="shrink-0">
          <CardHeader className="pb-3 pt-4 px-4">
            <div className="flex flex-wrap gap-4 items-end">
              <div className="w-64">
                <ModelSelector
                  models={modelsQuery.data?.data?.map(m => m.id) || []}
                  selectedModel={selectedModel}
                  onModelSelect={setSelectedModel}
                  isLoading={modelsQuery.isLoading}
                  error={modelsQuery.isError ? "Failed to load models" : null}
                />
              </div>
              <div className="w-48">
                <label className="text-sm text-muted-foreground mb-1.5 block">
                  Provider (optional)
                </label>
                <Input
                  placeholder="e.g., cerebras"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                  data-testid="input-provider"
                />
              </div>
              <div className="flex-1 min-w-[200px]">
                <label className="text-sm text-muted-foreground mb-1.5 block">
                  Search Cases
                </label>
                <Input
                  placeholder="Search by case ID or query..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  data-testid="input-search"
                />
              </div>
              <Button
                variant="outline"
                onClick={toggleAllSelection}
                data-testid="button-select-all"
              >
                {filteredCases.every(tc => tc.isSelected) ? "Deselect All" : "Select All"}
              </Button>
              <Button
                onClick={() => runMutation.mutate()}
                disabled={runMutation.isPending || selectedCount === 0}
                data-testid="button-run"
              >
                {runMutation.isPending ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Play className="h-4 w-4 mr-2" />
                )}
                Run Selected ({selectedCount})
              </Button>
              {currentRunId && (
                <Button
                  variant="secondary"
                  onClick={() => evaluateMutation.mutate()}
                  disabled={evaluateMutation.isPending}
                  data-testid="button-evaluate"
                >
                  {evaluateMutation.isPending ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <ClipboardCheck className="h-4 w-4 mr-2" />
                  )}
                  Evaluate
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => testCasesQuery.refetch()}
                disabled={testCasesQuery.isFetching}
                data-testid="button-refresh"
              >
                <RefreshCw className={`h-4 w-4 ${testCasesQuery.isFetching ? "animate-spin" : ""}`} />
              </Button>
            </div>
            {runMutation.isError && (
              <div className="mt-2 text-sm text-destructive flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                {runMutation.error?.message || "Failed to run tests"}
              </div>
            )}
            {currentRunId && (
              <div className="mt-2 text-sm text-muted-foreground">
                Run ID: <Badge variant="outline" className="font-mono">{currentRunId}</Badge>
              </div>
            )}
            
            {evaluationComplete && runStats.gradedSteps > 0 && (
              <div className="mt-3 p-3 bg-muted/50 rounded-lg">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Average Score:</span>
                    <Badge variant="secondary" className="text-lg font-bold" data-testid="badge-average-score">
                      {runStats.averageScore}/10
                    </Badge>
                  </div>
                  <Separator orientation="vertical" className="h-6" />
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">Pass Rate:</span>
                    <Badge 
                      variant={runStats.passRate >= 80 ? "default" : runStats.passRate >= 50 ? "secondary" : "destructive"}
                      data-testid="badge-pass-rate"
                    >
                      {runStats.passRate}%
                    </Badge>
                  </div>
                  <Separator orientation="vertical" className="h-6" />
                  <div className="flex items-center gap-4 text-sm">
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="h-4 w-4 text-green-500" />
                      {runStats.passedSteps} passed
                    </span>
                    <span className="flex items-center gap-1">
                      <XCircle className="h-4 w-4 text-red-500" />
                      {runStats.failedSteps} failed
                    </span>
                    {runStats.durationMs !== null && (
                      <span className="text-muted-foreground" data-testid="text-duration">
                        {formatDuration(runStats.durationMs)}
                      </span>
                    )}
                  </div>
                  <div className="ml-auto">
                    <Button
                      size="sm"
                      onClick={() => saveHistoryMutation.mutate()}
                      disabled={saveHistoryMutation.isPending || saveHistoryMutation.isSuccess}
                      data-testid="button-save-history"
                    >
                      {saveHistoryMutation.isPending ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : saveHistoryMutation.isSuccess ? (
                        <CheckCircle2 className="h-4 w-4 mr-2" />
                      ) : (
                        <Save className="h-4 w-4 mr-2" />
                      )}
                      {saveHistoryMutation.isSuccess ? "Saved" : "Save to History"}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </CardHeader>
        </Card>

        {showHistory && (
          <Card className="shrink-0">
            <CardHeader className="pb-2 pt-3 px-4">
              <div className="flex items-center justify-between">
                <h2 className="font-medium flex items-center gap-2">
                  <History className="h-4 w-4" />
                  Run History
                </h2>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => historyQuery.refetch()}
                  disabled={historyQuery.isFetching}
                >
                  <RefreshCw className={`h-4 w-4 ${historyQuery.isFetching ? "animate-spin" : ""}`} />
                </Button>
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {historyQuery.isLoading && (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              )}
              {historyQuery.isError && (
                <div className="text-sm text-destructive py-2">Failed to load history</div>
              )}
              {historyQuery.isSuccess && historyQuery.data.length === 0 && (
                <div className="text-sm text-muted-foreground py-2">No previous runs saved</div>
              )}
              {historyQuery.isSuccess && historyQuery.data.length > 0 && (
                <ScrollArea className="max-h-48">
                  <div className="space-y-2">
                    {historyQuery.data.map((session) => (
                      <div 
                        key={session.id}
                        className="flex items-center gap-3 p-2 rounded-md bg-muted/30 hover:bg-muted/50"
                        data-testid={`history-item-${session.id}`}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="font-mono text-xs truncate max-w-[200px]">
                              {session.model}
                            </Badge>
                            {session.provider && (
                              <Badge variant="secondary" className="text-xs">
                                {session.provider}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                            <span>{new Date(session.createdAt).toLocaleString()}</span>
                            <span>{session.testCaseIds?.length || 0} cases</span>
                            {session.durationMs && (
                              <span>{formatDuration(session.durationMs)}</span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge 
                            variant={session.averageScore >= 7 ? "default" : session.averageScore >= 5 ? "secondary" : "destructive"}
                            className="font-bold"
                          >
                            {session.averageScore}/10
                          </Badge>
                          <Badge variant="outline">
                            {session.passedSteps}/{session.totalSteps} passed
                          </Badge>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => deleteHistoryMutation.mutate(session.id)}
                            disabled={deleteHistoryMutation.isPending}
                            data-testid={`button-delete-history-${session.id}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              )}
            </CardContent>
          </Card>
        )}

        <div className="flex-1 overflow-hidden">
          {testCasesQuery.isLoading && (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          )}
          {testCasesQuery.isError && (
            <div className="p-4 text-sm text-destructive flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              Failed to load test cases
            </div>
          )}
          {testCasesQuery.isSuccess && filteredCases.length === 0 && (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
              {searchQuery ? "No matching test cases" : "No test cases found"}
            </div>
          )}
          {testCasesQuery.isSuccess && filteredCases.length > 0 && (
            <ScrollArea className="h-full">
              <div className="space-y-3 pr-4">
                {filteredCases.map(tc => (
                  <TestCaseCard
                    key={tc.id}
                    testCase={tc}
                    onToggleSelect={() => toggleCaseSelection(tc.id)}
                    expanded={expandedCases.has(tc.id)}
                    onToggleExpand={() => toggleExpand(tc.id)}
                  />
                ))}
              </div>
            </ScrollArea>
          )}
        </div>
      </div>
    </div>
  );
}
