const fs = require('fs');

const file = 'C:/RINU/MIPS/MIPS/starling/src/components/ui/Logo/Logo.tsx';
let content = fs.readFileSync(file, 'utf8');

// Replace dark colors with currentColor
content = content.replace(/'rgb\(16,24,32\)'/g, "'currentColor'");
content = content.replace(/'rgb\(0,0,0\)'/g, "'currentColor'");

// Add text-foreground to the SVG class
if (!content.includes('className="text-foreground ')){
    content = content.replace(/<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/g, '<svg className="text-foreground transition-colors" xmlns="http://www.w3.org/2000/svg"');
}

fs.writeFileSync(file, content, 'utf8');
