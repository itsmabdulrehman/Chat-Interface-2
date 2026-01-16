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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  Bot
} from "lucide-react";
import { Link } from "wouter";
import { ThemeToggle } from "@/components/theme-toggle";
import { apiRequest } from "@/lib/queryClient";

const PROVIDERS_AND_MODELS: Record<string, { name: string; models: string[] }> = {
  cerebras: {
    name: "Cerebras",
    models: [
      "llama-3.3-70b",
      "llama-3.1-8b",
      "llama-4-scout-17b-16e-instruct",
      "gpt-oss-120b",
      "gpt-oss-20b",
    ],
  },
  openai: {
    name: "OpenAI",
    models: [
      "gpt-4o",
      "gpt-4o-mini",
      "gpt-4-turbo",
      "gpt-3.5-turbo",
    ],
  },
  anthropic: {
    name: "Anthropic",
    models: [
      "claude-sonnet-4-20250514",
      "claude-3-5-sonnet-20241022",
      "claude-3-5-haiku-20241022",
      "claude-3-opus-20240229",
    ],
  },
  google: {
    name: "Google",
    models: [
      "gemini-2.0-flash-exp",
      "gemini-1.5-pro",
      "gemini-1.5-flash",
      "gemini-1.5-flash-8b",
    ],
  },
  meta: {
    name: "Meta",
    models: [
      "llama-3.3-70b-instruct",
      "llama-3.1-405b-instruct",
      "llama-3.1-70b-instruct",
      "llama-3.1-8b-instruct",
    ],
  },
};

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
  const [selectedProvider, setSelectedProvider] = useState<string>("cerebras");
  const [selectedModel, setSelectedModel] = useState<string>("llama-3.3-70b");
  const [currentRunId, setCurrentRunId] = useState<string | null>(null);
  const [overallScore, setOverallScore] = useState<{ average: number; total: number; passed: number; failed: number } | null>(null);

  const availableModels = PROVIDERS_AND_MODELS[selectedProvider]?.models || [];

  const handleProviderChange = (provider: string) => {
    setSelectedProvider(provider);
    const firstModel = PROVIDERS_AND_MODELS[provider]?.models[0];
    if (firstModel) {
      setSelectedModel(firstModel);
    }
  };

  const testCasesQuery = useQuery<TestCasesResponse>({
    queryKey: ["/api/test-cases?sheet=MTX_TEST_CASES_V2"],
  });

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
      // Reset overall score when starting a new run
      setOverallScore(null);
      
      const selectedIds = Array.from(testCases.values())
        .filter(tc => tc.isSelected)
        .map(tc => tc.id);
      
      if (selectedIds.length === 0) {
        throw new Error("No test cases selected");
      }

      const payload = {
        specific_ids: selectedIds,
        limit: selectedIds.length,
        provider: selectedProvider,
        model: selectedModel,
      };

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
      let totalScore = 0;
      let count = 0;
      let passed = 0;
      let failed = 0;

      setTestCases(prev => {
        const next = new Map(prev);
        for (const evaluation of data) {
          const caseId = evaluation.CASE_ID;
          const tc = next.get(caseId);
          if (tc) {
            const stepIdx = evaluation.STEP - 1;
            if (tc.steps[stepIdx]) {
              // Support both uppercase and lowercase field names
              const gradePass = evaluation.GRADE_PASS ?? evaluation.grade_pass;
              const gradeReason = evaluation.GRADE_REASON ?? evaluation.grade_reason;
              const gradeScore = evaluation.GRADE_SCORE ?? evaluation.grade_score;
              
              tc.steps[stepIdx].status = gradePass ? "graded_pass" : "graded_fail";
              tc.steps[stepIdx].gradeReason = gradeReason;
              tc.steps[stepIdx].gradeScore = gradeScore;

              // Accumulate score statistics
              if (gradeScore !== undefined) {
                totalScore += gradeScore;
                count++;
              }
              if (gradePass) {
                passed++;
              } else {
                failed++;
              }
            }
            next.set(caseId, { ...tc });
          }
        }
        return next;
      });

      // Calculate and set overall score
      if (count > 0) {
        setOverallScore({
          average: totalScore / count,
          total: count,
          passed,
          failed,
        });
      }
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
        <ThemeToggle />
      </header>

      <div className="flex-1 overflow-hidden p-4 flex flex-col gap-4">
        <Card className="shrink-0">
          <CardHeader className="pb-3 pt-4 px-4">
            <div className="flex flex-wrap gap-4 items-end">
              <div className="w-40">
                <label className="text-sm text-muted-foreground mb-1.5 block">
                  Provider
                </label>
                <Select value={selectedProvider} onValueChange={handleProviderChange}>
                  <SelectTrigger data-testid="select-provider">
                    <SelectValue placeholder="Select provider" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PROVIDERS_AND_MODELS).map(([key, { name }]) => (
                      <SelectItem key={key} value={key}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="w-56">
                <label className="text-sm text-muted-foreground mb-1.5 block">
                  Model
                </label>
                <Select value={selectedModel} onValueChange={setSelectedModel}>
                  <SelectTrigger data-testid="select-model">
                    <SelectValue placeholder="Select model" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableModels.map((model) => (
                      <SelectItem key={model} value={model}>
                        {model}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
            {overallScore && (
              <div className="mt-3 p-3 rounded-lg border bg-muted/30 flex items-center gap-6" data-testid="overall-score-panel">
                <div className="flex items-center gap-2">
                  <div className={`text-3xl font-bold ${overallScore.average >= 7 ? "text-green-600 dark:text-green-400" : overallScore.average >= 5 ? "text-yellow-600 dark:text-yellow-400" : "text-red-600 dark:text-red-400"}`}>
                    {overallScore.average.toFixed(1)}
                  </div>
                  <div className="text-sm text-muted-foreground">/10</div>
                </div>
                <Separator orientation="vertical" className="h-8" />
                <div className="flex items-center gap-4 text-sm">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" />
                    <span className="font-medium">{overallScore.passed}</span>
                    <span className="text-muted-foreground">passed</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <XCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
                    <span className="font-medium">{overallScore.failed}</span>
                    <span className="text-muted-foreground">failed</span>
                  </div>
                  <div className="text-muted-foreground">
                    ({overallScore.total} total steps)
                  </div>
                </div>
              </div>
            )}
          </CardHeader>
        </Card>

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
