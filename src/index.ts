#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import fs from "fs/promises";
import path from "path";
import { glob } from "glob";
import { fileURLToPath } from "url";

// Configuration
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DOCS_PATH = process.env.DOCS_PATH || path.resolve(__dirname, "../../books-app-docs");

const server = new Server(
  {
    name: "books-docs",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "listDocs",
        description: "List files and directories in the documentation folder",
        inputSchema: {
          type: "object",
          properties: {
            path: {
              type: "string",
              description: "Relative path to list (optional, defaults to root)",
            },
            scope: {
              type: "string",
              enum: ["backend", "frontend", "shared", "root"],
              description: "Scope of documentation to list (optional)",
            },
          },
        },
      },
      {
        name: "readDoc",
        description: "Read the content of a specific documentation file",
        inputSchema: {
          type: "object",
          properties: {
            relativePath: {
              type: "string",
              description: "Relative path to the file from the docs root",
            },
          },
          required: ["relativePath"],
        },
      },
      {
        name: "searchDocs",
        description: "Search for text in documentation files",
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "Text to search for",
            },
            scope: {
              type: "string",
              enum: ["backend", "frontend", "shared", "root"],
              description: "Scope of documentation to search (optional)",
            },
            maxResults: {
              type: "number",
              description: "Maximum number of results to return (default: 10)",
            },
          },
          required: ["query"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    if (name === "listDocs") {
      const subPath = (args?.path as string) || "";
      const scope = (args?.scope as string) || "root";
      
      let searchPath = DOCS_PATH;
      if (scope !== "root") {
        searchPath = path.join(DOCS_PATH, scope);
      }
      searchPath = path.join(searchPath, subPath);
      
      // Security check
      if (!searchPath.startsWith(DOCS_PATH)) {
        throw new Error("Access denied: Path outside of docs directory");
      }

      try {
        const files = await fs.readdir(searchPath, { withFileTypes: true });
        const fileList = files.map(f => f.isDirectory() ? `${f.name}/` : f.name);
        
        return {
          content: [
            {
              type: "text",
              text: fileList.join("\n"),
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Error listing directory: ${err}`,
            },
          ],
          isError: true,
        };
      }
    }

    if (name === "readDoc") {
      const relativePath = args?.relativePath as string;
      const fullPath = path.join(DOCS_PATH, relativePath);

      // Security check
      if (!fullPath.startsWith(DOCS_PATH)) {
        throw new Error("Access denied: Path outside of docs directory");
      }

      try {
        const content = await fs.readFile(fullPath, "utf-8");
        return {
          content: [
            {
              type: "text",
              text: content,
            },
          ],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: `Error reading file: ${err}`,
            },
          ],
          isError: true,
        };
      }
    }

    if (name === "searchDocs") {
      const query = (args?.query as string).toLowerCase();
      const scope = (args?.scope as string) || "root";
      const maxResults = (args?.maxResults as number) || 10;

      let searchCwd = DOCS_PATH;
      if (scope !== "root") {
        searchCwd = path.join(DOCS_PATH, scope);
      }

      const files = await glob("**/*.md", { 
        cwd: searchCwd, 
        nodir: true,
        ignore: [".git/**", "node_modules/**"] 
      });

      const results = [];
      let count = 0;

      for (const file of files) {
        if (count >= maxResults) break;
        
        const fullPath = path.join(searchCwd, file);
        const content = await fs.readFile(fullPath, "utf-8");
        
        if (content.toLowerCase().includes(query)) {
          const index = content.toLowerCase().indexOf(query);
          const start = Math.max(0, index - 50);
          const end = Math.min(content.length, index + query.length + 50);
          const snippet = content.substring(start, end).replace(/\n/g, " ");
          
          results.push(`File: ${scope !== 'root' ? scope + '/' : ''}${file}\nSnippet: ...${snippet}...`);
          count++;
        }
      }

      return {
        content: [
          {
            type: "text",
            text: results.length > 0 ? results.join("\n\n") : "No matches found.",
          },
        ],
      };
    }

    throw new Error(`Unknown tool: ${name}`);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      content: [
        {
          type: "text",
          text: `Error: ${errorMessage}`,
        },
      ],
      isError: true,
    };
  }
});

async function runServer() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Books Docs MCP Server running on stdio");
}

runServer().catch((error) => {
  console.error("Fatal error in server:", error);
  process.exit(1);
});
