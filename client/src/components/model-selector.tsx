import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Loader2, Cpu, Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface ModelSelectorProps {
  models: string[];
  selectedModel: string | null;
  onModelSelect: (model: string) => void;
  isLoading: boolean;
  error: string | null;
}

export function ModelSelector({ models, selectedModel, onModelSelect, isLoading, error }: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");

  const handleSelect = (value: string) => {
    onModelSelect(value);
    setOpen(false);
    setInputValue("");
  };

  const handleInputChange = (value: string) => {
    setInputValue(value);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && inputValue.trim()) {
      e.preventDefault();
      handleSelect(inputValue.trim());
    }
  };

  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Cpu className="h-4 w-4" />
        <span className="text-sm font-medium">Model</span>
      </div>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-[280px] justify-between bg-background border-border"
            disabled={isLoading}
            data-testid="select-model"
          >
            {isLoading ? (
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading models...</span>
              </div>
            ) : error ? (
              <span className="text-destructive">Error loading models</span>
            ) : selectedModel ? (
              <span className="truncate">{selectedModel}</span>
            ) : (
              <span className="text-muted-foreground">Select or type a model...</span>
            )}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[280px] p-0" align="start">
          <Command shouldFilter={true}>
            <CommandInput 
              placeholder="Search or type model name..." 
              value={inputValue}
              onValueChange={handleInputChange}
              onKeyDown={handleKeyDown}
              data-testid="input-model-search"
            />
            <CommandList>
              <CommandEmpty>
                {inputValue.trim() ? (
                  <div className="p-2 text-center">
                    <p className="text-sm text-muted-foreground mb-2">No matching models</p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleSelect(inputValue.trim())}
                      className="w-full"
                      data-testid="button-use-custom-model"
                    >
                      Use "{inputValue.trim()}"
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No models found</p>
                )}
              </CommandEmpty>
              <CommandGroup>
                {models.map((model) => (
                  <CommandItem
                    key={model}
                    value={model}
                    onSelect={() => handleSelect(model)}
                    data-testid={`select-model-option-${model}`}
                  >
                    <Check
                      className={cn(
                        "mr-2 h-4 w-4",
                        selectedModel === model ? "opacity-100" : "opacity-0"
                      )}
                    />
                    <span className="truncate">{model}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
