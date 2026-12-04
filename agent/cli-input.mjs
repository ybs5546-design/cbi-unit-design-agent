export function shellInput(line){
  return /^(?:PS\s+[^>]*>|>>|\$[\w:]+\s*=|@\(|&\s+|(?:node(?:\.exe)?|powershell|pwsh|Set-Location|Get-Content|cd)\s+|[A-Z]:\\)/i.test(line);
}
