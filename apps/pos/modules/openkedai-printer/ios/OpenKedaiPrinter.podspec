Pod::Spec.new do |s|
  s.name           = 'OpenKedaiPrinter'
  s.version        = '0.0.0'
  s.summary        = 'Raw ESC/POS printing over TCP for the OpenKedai POS'
  s.license        = 'AGPL-3.0-only'
  s.author         = 'The OpenKedai contributors'
  s.homepage       = 'https://github.com/OpenKedai/openkedai'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
