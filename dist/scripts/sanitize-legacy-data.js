"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const REPLACEMENTS = [
    // Specific titles
    [/Marcus Vance \(Senior Tech\)/g, 'Marcus Vance (Maintenance Lead)'],
    [/Marcus Vance \(Lead Tech\)/g, 'Marcus Vance (Maintenance Lead)'],
    [/Marcus Vance \(Reliability Specialist\)/g, 'Marcus Vance (Maintenance Lead)'],
    [/Senior Reliability Specialist Marcus Vance/g, 'Maintenance Lead Marcus Vance'],
    [/Marcus Vance \(Maint\)/g, 'Marcus Vance (Maint)'],
    [/Marcus Vance/g, 'Marcus Vance'],
    [/Dr\. Rachel Thorne \(Quality Assurance Lead\)/g, 'Dr. Rachel Thorne (QA Manager & HACCP Lead)'],
    [/Dr\. Rachel Thorne \(QA Lead\)/g, 'Dr. Rachel Thorne (QA Manager & HACCP Lead)'],
    [/Dr\. Rachel Thorne/g, 'Dr. Rachel Thorne'],
    [/Rachel Thorne/g, 'Dr. Rachel Thorne'],
    [/Dr\. Aris Thorne \(QA\)/g, 'Dr. Rachel Thorne (QA)'],
    [/Sarah Jenkins \(Lead Tech\)/g, 'Marcus Vance (Maintenance Lead)'],
    [/Sarah Jenkins \(Quality Tech\)/g, 'Maya Patel (QA Tech)'],
    [/Sarah Jenkins \(Prod\)/g, 'Sarah Jenkins (Prod)'],
    [/Sarah Jenkins/g, 'Dr. Rachel Thorne'],
    [/Carlos Mendez \(Mechanical Lead\)/g, 'Marcus Vance (Maintenance Lead)'],
    [/Carlos Mendez/g, 'Carlos Mendez'],
    [/Elena Rostova \(Autonomous Care\)/g, 'Noah Bennett (Machine Operator)'],
    [/Elena Rostova \(Lead Planner\)/g, 'Alex Morgan (Plant Manager)'],
    [/Elena Rostova \(Operator\)/g, 'Noah Bennett (Operator)'],
    [/Supervisor Elena Rostova/g, 'Supervisor Sarah Jenkins'],
    [/Elena Rostova/g, 'Sarah Jenkins'],
    [/Alexander Vance \(Lead Scheduler\)/g, 'Alex Morgan (Plant Manager)'],
    [/Alexander Vance \(Operations Supervisor\)/g, 'Sarah Jenkins (Operations Supervisor)'],
    [/Alexander Vance \(Line Operator\)/g, 'Noah Bennett (Line Operator)'],
    [/Alexander Vance/g, 'Sarah Jenkins'],
    [/Dave Miller/g, 'Marcus Vance'],
    [/Arthur Sterling/g, 'Victoria Sterling'],
    [/Viktor Hayes/g, 'Alex Morgan'],
    // Specific old facility / company names in UI strings
    [/Indore Mega Bottling & Canning Facility/g, 'Plant 1 - Meat Processing & Smokehouse Facility'],
    [/Indore Mega Bottling Facility/g, 'Plant 1 - Meat Processing & Smokehouse Facility'],
    [/Indore Mega Facility/g, 'Plant 1 - Meat Processing & Smokehouse Facility'],
    [/Indore Plant/g, 'Plant 1 - Meat Processing & Smokehouse Facility'],
    [/Indore Packaging & Beverage Ingredients Ltd/g, 'Winpak Packaging & Specialty Films Ltd'],
    [/Safety Lead \(Indore Plant\)/g, 'Dr. Rachel Thorne (QA & Safety Lead)'],
    [/WH-MAIN-INDORE/g, 'WH-MEAT-01'],
];
const TARGET_DIRS = [
    path_1.default.resolve('d:/kiaan/Maintenance-os/MaintenX-OS/frontend/src'),
    path_1.default.resolve('d:/kiaan/Maintenance-os/MaintenX-OS/backend/src'),
];
function processDirectory(dir) {
    const entries = fs_1.default.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path_1.default.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name !== 'node_modules' && entry.name !== '.git' && entry.name !== 'dist' && entry.name !== 'build') {
                processDirectory(fullPath);
            }
        }
        else if (/\.(jsx?|tsx?|json)$/.test(entry.name)) {
            // Don't modify migration files or this script itself
            if (entry.name === 'sanitize-legacy-data.ts')
                continue;
            let content = fs_1.default.readFileSync(fullPath, 'utf8');
            let modified = false;
            for (const [regex, replacement] of REPLACEMENTS) {
                if (regex.test(content)) {
                    content = content.replace(regex, replacement);
                    modified = true;
                }
            }
            if (modified) {
                fs_1.default.writeFileSync(fullPath, content, 'utf8');
                console.log(`Updated: ${fullPath}`);
            }
        }
    }
}
for (const d of TARGET_DIRS) {
    processDirectory(d);
}
console.log('Sanitization complete!');
