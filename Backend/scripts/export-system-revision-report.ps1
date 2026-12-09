param([string]$ReportName='SPARTMENT System Revision Test Results')
$ErrorActionPreference='Stop'
if([IO.Path]::GetFileName($ReportName) -ne $ReportName){throw 'Use a filename without directory components.'}
$revisionRoot=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$revisionDocx=Join-Path $revisionRoot ('outputs/system-revisions/'+$ReportName+'.docx')
$revisionPdf=Join-Path $revisionRoot ('outputs/system-revisions/'+$ReportName+'.pdf')
if(!(Test-Path -LiteralPath $revisionDocx)){throw 'Build the DOCX first.'}
$revisionWord=$null
$revisionDocument=$null
$revisionOwnWord=$false
try {
  $revisionWord=New-Object -ComObject Word.Application
  $revisionOwnWord=$revisionWord.Documents.Count -eq 0
  if($revisionOwnWord){$revisionWord.Visible=$false}
  $revisionDocument=$revisionWord.Documents.Open($revisionDocx,$false,$true,$false)
  $revisionDocument.Repaginate()
  [void]$revisionDocument.Fields.Update()
  $revisionPages=$revisionDocument.ComputeStatistics(2)
  $revisionDocument.ExportAsFixedFormat($revisionPdf,17)
  Write-Output "Exported $revisionPages pages: $revisionPdf"
} finally {
  if($null -ne $revisionDocument){$revisionDocument.Close(0);[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($revisionDocument)}
  if($null -ne $revisionWord){
    if($revisionOwnWord){try{$revisionWord.Quit()}catch{Write-Warning 'Word exited before the final automation cleanup.'}}
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($revisionWord)
  }
}
