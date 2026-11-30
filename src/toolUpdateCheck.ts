import * as https from 'https';

export function isWeeklyCheckTime(dayInWeek = 2, beginHour = 7, endHour = 12, now = new Date()): boolean {
    const hour = now.getHours();
    return now.getDay() === dayInWeek && hour >= beginHour && hour <= endHour;
}

interface InstalledTool {
    name: string;
    md5: string;
    equivalentMd5?: ReadonlySet<string>;
}

interface ToolUpdateCheckOptions {
    sources: readonly string[];
    firstSource: number;
    getInstalledTools: () => readonly InstalledTool[];
    now?: Date;
    force?: boolean;
    readManifest?: (url: string) => Promise<string>;
    onSourceError?: (url: string, error: unknown) => void;
}

export async function checkToolUpdates(options: ToolUpdateCheckOptions) {
    if (!options.force && !isWeeklyCheckTime(2, 7, 12, options.now)) {
        return;
    }
    const installed = options.getInstalledTools();
    if (!installed.length) {
        return;
    }

    for (let offset = 0; offset < options.sources.length; offset++) {
        const index = (options.firstSource + offset) % options.sources.length;
        const source = options.sources[index];
        try {
            const manifest = await (options.readManifest || readToolUpdateManifest)(source);
            const digests = new Map<string, string>();
            for (const line of manifest.split(/\r?\n/)) {
                const match = /^([a-f0-9]{32})[ \t]+(\S+)[ \t]*$/i.exec(line);
                if (!match) {
                    continue;
                }
                const md5 = match[1].toLowerCase();
                if (digests.has(match[2]) && digests.get(match[2]) !== md5) {
                    throw new Error(`Conflicting MD5 values for ${match[2]}`);
                }
                digests.set(match[2], md5);
            }
            const tools = installed.map(tool => {
                const latest = digests.get(tool.name);
                if (!latest) {
                    throw new Error(`Missing MD5 for ${tool.name}`);
                }
                const current = tool.md5.toLowerCase();
                return { name: tool.name, current, latest, outdated: current !== latest && !tool.equivalentMd5?.has(current) };
            });
            return { index, source, tools };
        } catch (error) {
            options.onSourceError?.(source, error);
        }
    }
    return;
}

export function readToolUpdateManifest(url: string, requestManifest = https.get): Promise<string> {
    return new Promise((resolve, reject) => {
        const request = requestManifest(url, response => {
            response.on('error', reject);
            if (response.statusCode !== 200) {
                response.resume();
                reject(new Error(`HTTP ${response.statusCode}`));
                return;
            }

            response.setEncoding('utf8');
            let text = '';
            response.on('data', (chunk: string) => {
                text += chunk;
                if (text.length > 256 * 1024) {
                    response.destroy(new Error('Tool update manifest exceeds 256 KiB'));
                }
            });
            response.on('end', () => resolve(text));
            response.on('aborted', () => reject(new Error('Tool update manifest response aborted')));
        });
        request.on('error', reject);
        request.setTimeout(5000, () => request.destroy(new Error('Tool update manifest request timed out')));
    });
}
