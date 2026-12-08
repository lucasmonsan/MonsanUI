<script lang="ts">
	import CodeRunner, { type CodeRunnerProps } from './CodeRunner.svelte';

	let {
		code = $bindable(`algoritmo "sem nome"
var

inicio

fimalgoritmo`),
		historyKey,
		disabled = false,
		externalResults = false,
		resultsPortalTarget = null,
		resultsSide = 'right',
		onToggleResultsSide,
		onOutputsChange,
		onPreviewChange,
		onSuccess,
		onFailure,
		onsave,
		floatingActions,
		userId,
		fileName,
		height = '100%',
		fill = false,
		defaultFocusMode = true,
		previewCode
	}: CodeRunnerProps = $props();
</script>

<CodeRunner
	bind:code
	{historyKey}
	language="portugol"
	{disabled}
	{externalResults}
	{resultsPortalTarget}
	{resultsSide}
	{onToggleResultsSide}
	{onOutputsChange}
	{onPreviewChange}
	{onSuccess}
	{onFailure}
	{onsave}
	{floatingActions}
	{userId}
	{fileName}
	{height}
	{fill}
	{defaultFocusMode}
	{previewCode}
/>
