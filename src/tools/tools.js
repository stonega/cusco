import { importPackageModule } from '../packageLoader.js';

const implementation = await importPackageModule('toolRuntime/tools.js');

export const {
    calculateExpression,
    summarizeStructuredData,
    extractExaSearchResults,
    extractDeepSeekSearchResults,
    extractDuckDuckGoSearchResults,
    searchWeb,
    listLocalDirectory,
    readLocalTextFile,
    commandUsesSudo,
    normalizeBashTimeoutSeconds,
    collapseTerminalProgress,
    redactSensitiveText,
    runBashCommand,
    parseToolRequest,
    toolResultStatus,
    formatToolResultForTranscript,
    ToolManager,
} = implementation;
