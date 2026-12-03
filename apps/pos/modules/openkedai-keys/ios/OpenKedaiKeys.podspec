Pod::Spec.new do |s|
  s.name           = 'OpenKedaiKeys'
  s.version        = '0.0.0'
  s.summary        = 'Reports hardware key presses, for keyboard barcode scanners'
  s.license        = 'AGPL-3.0-only'
  s.author         = 'The OpenKedai contributors'
  s.homepage       = 'https://github.com/OpenKedai/openkedai'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
