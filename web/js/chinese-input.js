(async () => {
	chineseInput('textarea#chinese-input', {
		active: true,
		allowHide: true,
		input: {
			initial: 'simplified',
			allowChange: true,
		},
	});
})();